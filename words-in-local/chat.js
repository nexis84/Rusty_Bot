// Words in Local — browser chat client.
//
// Connects read-only to Twitch (anonymous IRC, no auth) and Kick (Pusher
// realtime, credentials resolved through the RustyBot API relay) and emits a
// single normalised message stream for the game engine.
//
// Exposes WILChat.createChat({onMessage, onStatus}) with:
//   setTwitch(channel)  - channel login name, "" to disconnect
//   setKick(chatroomId) - numeric chatroom id, 0/null to disconnect
//   resolveKickChannel(slug) - Promise<{chatroomId, broadcasterUserId}>
//   disconnectAll(), status fields per platform

(function (root) {
  'use strict';

  var TWITCH_IRC = 'wss://irc-ws.chat.twitch.tv:443';
  var API_BASE = 'https://api.rustybot.co.uk';
  var PUSHER_PARAMS = '?protocol=7&client=js&version=8.4.0&flash=false';
  var MAX_BACKOFF_MS = 30000;
  var SILENCE_RECONNECT_MS = 120000;

  function nowMs() { return Date.now(); }

  // ------------------------------------------------------------ twitch ---
  function TwitchConn(channel, handlers) {
    this.channel = channel;
    this.handlers = handlers;
    this.ws = null;
    this.retry = 0;
    this.subscribed = false;
    this.lastData = 0;
    this.closed = false;
    this.timer = null;
    this.seenIds = [];
    this.connect();
  }

  TwitchConn.prototype.connect = function () {
    var self = this;
    if (this.closed) return;
    this.handlers.status('twitch', 'connecting');
    try { this.ws = new WebSocket(TWITCH_IRC); }
    catch (e) { return this.scheduleReconnect(); }

    this.ws.onopen = function () {
      self.ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      self.ws.send('PASS SCHMOOPIIE');
      self.ws.send('NICK justinfan' + (10000 + Math.floor(Math.random() * 90000)));
      self.ws.send('JOIN #' + self.channel);
      self.retry = 0;
      self.lastData = nowMs();
      self.handlers.status('twitch', 'live');
    };
    this.ws.onmessage = function (evt) { self.onData(evt.data); };
    this.ws.onclose = function () {
      if (self.closed) return;
      self.subscribed = false;
      self.handlers.status('twitch', 'connecting');
      self.scheduleReconnect();
    };
    this.ws.onerror = function () { /* close handler drives reconnect */ };
  };

  TwitchConn.prototype.scheduleReconnect = function () {
    var self = this;
    if (this.closed) return;
    var delay = Math.min(MAX_BACKOFF_MS, 1000 * Math.pow(2, this.retry++));
    clearTimeout(this.timer);
    this.timer = setTimeout(function () { self.connect(); }, delay);
  };

  TwitchConn.prototype.onData = function (raw) {
    var self = this;
    this.lastData = nowMs();
    raw.split('\r\n').forEach(function (line) {
      if (!line) return;
      if (line.indexOf('PING') === 0) {
        self.send('PONG :tmi.twitch.tv');
        return;
      }
      if (line.indexOf('RECONNECT') !== -1) {
        try { self.ws.close(); } catch (e) { /* ignore */ }
        return;
      }
      var tags = {};
      var rest = line;
      if (line.charAt(0) === '@') {
        var sp = line.indexOf(' ');
        var tagStr = line.slice(1, sp);
        rest = line.slice(sp + 1);
        tagStr.split(';').forEach(function (pair) {
          var eq = pair.indexOf('=');
          if (eq === -1) return;
          tags[pair.slice(0, eq)] = pair.slice(eq + 1).replace(/\\s/g, ' ').replace(/\\\\/g, '\\').replace(/\\:/g, ';');
        });
      }
      if (rest.indexOf(' PRIVMSG ') === -1) return;
      var hashIdx = rest.indexOf('#');
      if (hashIdx === -1) return;
      var msgStart = rest.indexOf(' ', rest.indexOf(' PRIVMSG '));
      var userPart = rest.slice(1, msgStart).split('!')[0];
      var text = rest.slice(rest.indexOf(' :', hashIdx) + 2);
      if (!userPart || !text) return;
      var id = tags['id'] || '';
      if (id) {
        if (self.seenIds.indexOf(id) !== -1) return;
        self.seenIds.push(id);
        if (self.seenIds.length > 200) self.seenIds.splice(0, 100);
      }
      self.handlers.message({
        platform: 'twitch',
        id: id,
        login: userPart.toLowerCase(),
        name: tags['display-name'] || tags['display_name'] || userPart,
        text: text,
        color: tags['color'] || '',
        at: nowMs()
      });
    });
  };

  TwitchConn.prototype.send = function (line) {
    try { if (this.ws && this.ws.readyState === 1) this.ws.send(line); } catch (e) { /* ignore */ }
  };

  TwitchConn.prototype.close = function () {
    this.closed = true;
    clearTimeout(this.timer);
    try { if (this.ws) this.ws.close(); } catch (e) { /* ignore */ }
    this.handlers.status('twitch', 'offline');
  };

  // -------------------------------------------------------------- kick ---
  function KickConn(chatroomId, handlers) {
    this.chatroomId = chatroomId;
    this.handlers = handlers;
    this.ws = null;
    this.retry = 0;
    this.subscribed = false;
    this.subscribeSent = false;
    this.lastData = 0;
    this.closed = false;
    this.timer = null;
    this.seenIds = [];
    this.connect();
  }

  KickConn.prototype.connect = function () {
    var self = this;
    if (this.closed) return;
    this.handlers.status('kick', 'connecting');
    // Credentials rotate; always resolve fresh, through our relay (CORS).
    fetchJson(API_BASE + '/api/kick/realtime/' + encodeURIComponent(this.chatroomId)).then(function (creds) {
      if (self.closed) return;
      var url = 'wss://ws-' + creds.cluster + '.pusher.com/app/' + creds.key + PUSHER_PARAMS;
      self.ws = new WebSocket(url);
      self.ws.onopen = function () {
        self.retry = 0;
        self.lastData = nowMs();
      };
      self.ws.onmessage = function (evt) { self.onData(evt.data); };
      self.ws.onclose = function () {
        if (self.closed) return;
        self.subscribed = false;
        self.subscribeSent = false;
        self.handlers.status('kick', 'connecting');
        self.scheduleReconnect();
      };
      self.ws.onerror = function () { /* close handler drives reconnect */ };
    }).catch(function () {
      if (self.closed) return;
      self.handlers.status('kick', 'error');
      self.scheduleReconnect();
    });
  };

  KickConn.prototype.scheduleReconnect = function () {
    var self = this;
    if (this.closed) return;
    var delay = Math.min(MAX_BACKOFF_MS, 1000 * Math.pow(2, this.retry++));
    clearTimeout(this.timer);
    this.timer = setTimeout(function () { self.connect(); }, delay);
  };

  KickConn.prototype.send = function (obj) {
    try {
      if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
    } catch (e) { /* ignore */ }
  };

  KickConn.prototype.subscribe = function () {
    if (this.subscribed || this.subscribeSent) return;
    this.subscribeSent = true;
    this.send({ event: 'pusher:subscribe', data: { auth: '', channel: 'chatrooms.' + this.chatroomId + '.v2' } });
  };

  KickConn.prototype.onData = function (raw) {
    var self = this;
    var evt;
    try { evt = JSON.parse(raw); } catch (e) { return; }
    this.lastData = nowMs();
    var name = evt.event || '';
    if (name === 'pusher:ping') {
      this.send({ event: 'pusher:pong', data: {} });
      return;
    }
    if (name === 'pusher:connection_established') { this.subscribe(); return; }
    if (name === 'pusher_internal:subscription_succeeded') {
      if (String(evt.channel || '').indexOf('.v2') !== -1) {
        this.subscribed = true;
        this.retry = 0;
        this.handlers.status('kick', 'live');
      }
      return;
    }

    var isChat = String(name).indexOf('ChatMessage') !== -1 || name === 'chat.message.sent';
    if (!isChat) return;
    var data = evt.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (e) { return; }
    }
    if (!data) return;
    var sender = data.sender || data.user || {};
    var login = String(sender.slug || sender.username || data.username || '').toLowerCase();
    var text = String(data.content || data.message || data.text || '');
    if (!login || !text) return;
    var id = String(data.id || '');
    if (id) {
      if (this.seenIds.indexOf(id) !== -1) return;
      this.seenIds.push(id);
      if (this.seenIds.length > 200) this.seenIds.splice(0, 100);
    }
    this.handlers.message({
      platform: 'kick',
      id: id,
      login: login,
      name: sender.username || sender.slug || login,
      text: text,
      color: (sender.identity && sender.identity.color) || '',
      at: nowMs()
    });
  };

  KickConn.prototype.close = function () {
    this.closed = true;
    clearTimeout(this.timer);
    try { if (this.ws) this.ws.close(); } catch (e) { /* ignore */ }
    this.handlers.status('kick', 'offline');
  };

  // ------------------------------------------------------------- utils ---
  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function createChat(opts) {
    opts = opts || {};
    var onMessage = opts.onMessage || function () {};
    var onStatus = opts.onStatus || function () {};
    var handlers = {
      message: function (msg) {
        try { onMessage(msg); } catch (e) { /* ignore */ }
      },
      status: function (platform, status) { onStatus(platform, status); }
    };
    var twitch = null;
    var kick = null;
    var twitchChannel = '';
    var kickChatroomId = null;

    return {
      setTwitch: function (channel) {
        channel = String(channel || '').trim().toLowerCase().replace(/^#/, '');
        if (channel === twitchChannel) return;
        twitchChannel = channel;
        if (twitch) { twitch.close(); twitch = null; }
        if (channel) twitch = new TwitchConn(channel, handlers);
        else onStatus('twitch', 'offline');
      },
      setKick: function (chatroomId) {
        chatroomId = chatroomId ? String(chatroomId).trim() : '';
        if (chatroomId === (kickChatroomId ? String(kickChatroomId) : '')) return;
        kickChatroomId = chatroomId || null;
        if (kick) { kick.close(); kick = null; }
        if (chatroomId) kick = new KickConn(chatroomId, handlers);
        else onStatus('kick', 'offline');
      },
      resolveKickChannel: function (slug) {
        slug = String(slug || '').trim().replace(/^@/, '');
        if (!slug) return Promise.reject(new Error('no kick slug'));
        return fetchJson(API_BASE + '/api/kick/channel/' + encodeURIComponent(slug));
      },
      twitchChannel: function () { return twitchChannel; },
      kickChatroomId: function () { return kickChatroomId; },
      disconnectAll: function () {
        if (twitch) { twitch.close(); twitch = null; }
        if (kick) { kick.close(); kick = null; }
        twitchChannel = '';
        kickChatroomId = null;
      },
      // Silence watchdog: reconnect anything that stopped delivering data.
      checkSilence: function () {
        var ts = nowMs();
        if (twitch && twitch.ws && ts - twitch.lastData > SILENCE_RECONNECT_MS) {
          try { twitch.ws.close(); } catch (e) { /* ignore */ }
        }
        if (kick && kick.ws && ts - kick.lastData > SILENCE_RECONNECT_MS) {
          try { kick.ws.close(); } catch (e) { /* ignore */ }
        }
      }
    };
  }

  root.WILChat = { createChat: createChat };
})(typeof window !== 'undefined' ? window : globalThis);

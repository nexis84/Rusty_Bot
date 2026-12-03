/* ==========================================================================
   RustyBot Christmas 2026
   - Generates the bulb strings on the section divider lines
   - Draws desktop/mobile-friendly snowfall with a settling snow bank
   Both effects are decorative and are disabled by prefers-reduced-motion.
   ========================================================================== */

(function () {
    'use strict';

    /* ---------------------------------------------------------------------
       Christmas lights
       --------------------------------------------------------------------- */

    var BULB_COLORS = ['#ff4b4b', '#36d97a', '#ffd23f', '#56b4ff'];
    var lineElements = Array.prototype.slice.call(
        document.querySelectorAll('.section-header .line')
    );

    function buildLights(line) {
        var width = line.clientWidth;
        if (!width) return;

        var spacing = width < 240 ? 20 : 30;
        var count = Math.max(2, Math.floor(width / spacing));
        var key = width + ':' + count;
        if (line.dataset.xmasKey === key) return;
        line.dataset.xmasKey = key;

        line.classList.add('xmas-line');
        line.setAttribute('aria-hidden', 'true');
        line.textContent = '';

        // A very short divider (common on mobile where a long heading fills
        // the row) looks better as just a wire than one squashed bulb.
        if (width < 50) return;

        var fragment = document.createDocumentFragment();
        for (var i = 0; i < count; i++) {
            var bulb = document.createElement('span');
            bulb.className = 'xmas-bulb';
            bulb.style.left = (((i + 0.5) / count) * 100).toFixed(3) + '%';
            bulb.style.setProperty('--bulb-color', BULB_COLORS[i % BULB_COLORS.length]);
            bulb.style.setProperty('--bulb-delay', ((i * 0.37) % 2.8).toFixed(2) + 's');
            fragment.appendChild(bulb);
        }
        line.appendChild(fragment);
    }

    function buildAllLights() {
        for (var i = 0; i < lineElements.length; i++) buildLights(lineElements[i]);
    }

    buildAllLights();

    var lightRefreshId = 0;
    function queueLightRefresh() {
        if (lightRefreshId) return;
        lightRefreshId = window.requestAnimationFrame(function () {
            lightRefreshId = 0;
            buildAllLights();
        });
    }

    window.addEventListener('resize', queueLightRefresh);
    if ('ResizeObserver' in window) {
        var lineObserver = new ResizeObserver(queueLightRefresh);
        for (var l = 0; l < lineElements.length; l++) lineObserver.observe(lineElements[l]);
    }

    /* ---------------------------------------------------------------------
       Snowfall + settling snow bank
       --------------------------------------------------------------------- */

    var canvas = document.getElementById('xmas-snow');
    if (!canvas) return;

    var bankCanvas = document.getElementById('xmas-snow-bank');
    if (!bankCanvas) return;

    var ctx = canvas.getContext('2d');
    var bankCtx = bankCanvas.getContext('2d');
    if (!ctx || !bankCtx) return;

    var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    var COLUMN = 6;
    var MAX_PILE = 44;
    var MELT_INTERVAL = 60000;
    var MELT_DURATION = 2600;
    var POINTER_RADIUS = 220;
    var POINTER_PUSH = 50;
    var POINTER_FOLLOW = 0.06;
    var MAX_PUSH = 150;
    var HIT_RADIUS = 20;
    var TWO_PI = Math.PI * 2;

    var SCORE_LEVELS = [
        { at: 0, color: '#cfd8e3', border: 'rgba(207, 216, 227, 0.32)', glow: 'rgba(207, 216, 227, 0.10)' },
        { at: 1, color: '#7cd4ff', border: 'rgba(124, 212, 255, 0.50)', glow: 'rgba(124, 212, 255, 0.26)' },
        { at: 5, color: '#36d97a', border: 'rgba(54, 217, 122, 0.50)', glow: 'rgba(54, 217, 122, 0.26)' },
        { at: 10, color: '#ffd23f', border: 'rgba(255, 210, 63, 0.55)', glow: 'rgba(255, 210, 63, 0.30)' },
        { at: 20, color: '#ff8a3d', border: 'rgba(255, 138, 61, 0.55)', glow: 'rgba(255, 138, 61, 0.30)' },
        { at: 30, color: '#ff4b6e', border: 'rgba(255, 75, 110, 0.60)', glow: 'rgba(255, 75, 110, 0.34)' },
        { at: 50, color: '#c77dff', border: 'rgba(199, 125, 255, 0.60)', glow: 'rgba(199, 125, 255, 0.36)' },
        { at: 75, color: '#e8d900', border: 'rgba(232, 217, 0, 0.70)', glow: 'rgba(232, 217, 0, 0.42)' },
        { at: 100, color: '#ffffff', border: 'rgba(255, 255, 255, 0.72)', glow: 'rgba(255, 255, 255, 0.46)' }
    ];

    var width = 0;
    var height = 0;
    var dpr = 1;
    var flakes = [];
    var pile = [];
    var smoothedPile = [];
    var spray = [];
    var sprayAccumulator = 0;
    var pileScale = 1;
    var melting = false;
    var meltStarted = 0;
    var nextMelt = 0;
    var lastTime = 0;
    var frameId = 0;
    var stopped = motionQuery.matches;

    var snowScore = 0;
    var hoveredFlake = null;
    var scorePanel = document.getElementById('snow-score');
    var scoreValue = document.getElementById('snow-score-value');
    var scoreLabel = document.getElementById('snow-score-label');

    var pointer = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        lastX: 0,
        lastY: 0,
        lastAt: 0
    };

    function randomBetween(min, max) {
        return min + Math.random() * (max - min);
    }

    function setupIcicles() {
        var boxes = document.querySelectorAll('.card-grid .card, .feat-grid .feat, .support-card');

        for (var i = 0; i < boxes.length; i++) {
            var box = boxes[i];
            if (box.querySelector('.xmas-icicle-layer')) continue;

            var layer = document.createElement('span');
            layer.className = 'xmas-icicle-layer';
            layer.setAttribute('aria-hidden', 'true');
            box.appendChild(layer);

            var boxWidth = box.clientWidth || 220;
            var count = Math.max(2, Math.min(6, Math.round(boxWidth / 80)));

            for (var n = 0; n < count; n++) {
                var icicle = document.createElement('span');
                icicle.className = 'xmas-icicle';

                var left = ((n + 0.5) / count) * 100 + randomBetween(-7, 7);
                left = Math.max(3, Math.min(97, left));

                var duration = randomBetween(8, 15);
                icicle.style.setProperty('--icicle-left', left.toFixed(2) + '%');
                icicle.style.setProperty('--icicle-width', randomBetween(3.2, 7.5).toFixed(1) + 'px');
                icicle.style.setProperty('--icicle-length', randomBetween(9, 21).toFixed(1) + 'px');
                icicle.style.setProperty('--icicle-duration', duration.toFixed(2) + 's');
                icicle.style.setProperty('--icicle-delay', (-Math.random() * duration).toFixed(2) + 's');
                icicle.style.setProperty('--icicle-drift', randomBetween(-8, 8).toFixed(1) + 'px');
                icicle.style.setProperty('--icicle-spin', randomBetween(-16, 16).toFixed(1) + 'deg');
                layer.appendChild(icicle);
            }
        }
    }

    function makeFlake(anywhere) {
        var radius = randomBetween(0.7, 2.6);
        return {
            x: Math.random() * width,
            y: anywhere ? Math.random() * height : randomBetween(-80, -8),
            r: radius,
            speed: randomBetween(26, 52) + radius * 11,
            sway: randomBetween(9, 26),
            swaySpeed: randomBetween(0.35, 1.05),
            phase: Math.random() * TWO_PI,
            alpha: randomBetween(0.35, 0.9),
            pushX: 0,
            pushY: 0,
            glow: 0
        };
    }

    function resetFlake(flake) {
        flake.x = Math.random() * width;
        flake.y = randomBetween(-80, -8);
        flake.r = randomBetween(0.7, 2.6);
        flake.speed = randomBetween(26, 52) + flake.r * 11;
        flake.sway = randomBetween(9, 26);
        flake.swaySpeed = randomBetween(0.35, 1.05);
        flake.alpha = randomBetween(0.35, 0.9);
        flake.pushX = 0;
        flake.pushY = 0;
        flake.glow = 0;
    }

    function setSize() {
        width = window.innerWidth;
        height = window.innerHeight;
        dpr = Math.min(window.devicePixelRatio || 1, 2);

        // Keep the canvas under ~4.5 megapixels so high-DPI/4K screens do not
        // waste a huge backing store on soft, low-detail snow.
        var maxCanvasPixels = 4500000;
        if (width * height * dpr * dpr > maxCanvasPixels) {
            dpr = Math.sqrt(maxCanvasPixels / (width * height));
        }

        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        bankCanvas.width = canvas.width;
        bankCanvas.height = canvas.height;
        bankCanvas.style.width = width + 'px';
        bankCanvas.style.height = height + 'px';
        bankCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        var columns = Math.ceil(width / COLUMN) + 1;
        var nextPile = new Array(columns).fill(0);
        if (pile.length) {
            for (var i = 0; i < columns; i++) {
                var source = Math.round((i / Math.max(1, columns - 1)) * (pile.length - 1));
                nextPile[i] = pile[source] || 0;
            }
        }
        pile = nextPile;

        var target = Math.max(45, Math.min(240, Math.round((width * height) / 8000)));
        while (flakes.length < target) flakes.push(makeFlake(true));
        if (flakes.length > target) flakes.length = target;

        for (var f = 0; f < flakes.length; f++) {
            if (flakes[f].x > width) flakes[f].x = Math.random() * width;
            if (flakes[f].y > height) flakes[f].y = Math.random() * height;
        }
    }

    function rebuildSmoothedPile() {
        var columns = pile.length;
        var radius = 5;
        smoothedPile.length = columns;

        for (var i = 0; i < columns; i++) {
            var weightedHeight = 0;
            var totalWeight = 0;

            for (var offset = -radius; offset <= radius; offset++) {
                var index = i + offset;
                if (index < 0 || index >= columns) continue;
                var weight = radius + 1 - Math.abs(offset);
                weightedHeight += (pile[index] || 0) * weight;
                totalWeight += weight;
            }

            var x = i * COLUMN;
            var edge = Math.min(1, x / 50, (width - x) / 50);
            var height = totalWeight ? weightedHeight / totalWeight : 0;
            smoothedPile[i] = Math.max(0, height * pileScale * Math.max(0, edge));
        }
    }

    function pileHeightAt(index) {
        return smoothedPile[index] || 0;
    }

    function addToPile(flake) {
        var column = Math.max(0, Math.min(pile.length - 1, Math.floor(flake.x / COLUMN)));
        var amount = 1.8 + flake.r * 1.9;

        pile[column] = Math.min(MAX_PILE, pile[column] + amount);
        if (column > 0) {
            pile[column - 1] = Math.min(MAX_PILE, pile[column - 1] + amount * 0.28);
        }
        if (column < pile.length - 1) {
            pile[column + 1] = Math.min(MAX_PILE, pile[column + 1] + amount * 0.28);
        }
    }

    function spawnSpray(centerColumn, intensity) {
        var column = Math.max(0, Math.min(pile.length - 1, centerColumn + Math.round(randomBetween(-4, 4))));
        var bankHeight = pileHeightAt(column);
        if (bankHeight < 1.5) return;

        var life = randomBetween(0.35, 0.8);
        spray.push({
            x: column * COLUMN + randomBetween(-3, 3),
            y: height - bankHeight - randomBetween(0, 2),
            vx: pointer.vx * 0.03 + randomBetween(-22, 22),
            vy: -randomBetween(28, 72) * (0.5 + intensity * 0.5),
            size: randomBetween(0.7, 1.7),
            alpha: randomBetween(0.5, 0.9),
            life: life,
            maxLife: life
        });
    }

    // Sweeping the pointer through the settled snow carves a shallow trail and
    // kicks up a small puff of loose snow.
    function interactWithBank(dt) {
        if (!pointer.active || melting || !pile.length) return;

        var speed = Math.sqrt(pointer.vx * pointer.vx + pointer.vy * pointer.vy);
        if (speed < 40) return;
        var centerColumn = Math.floor(pointer.x / COLUMN);
        if (centerColumn < 0 || centerColumn >= pile.length) return;

        var centerHeight = pileHeightAt(centerColumn);
        if (centerHeight < 1.5) return;
        if (pointer.y < height - centerHeight - 60) return;

        var intensity = Math.min(1, speed / 900);
        var radius = 64;
        var first = Math.max(0, Math.floor((pointer.x - radius) / COLUMN));
        var last = Math.min(pile.length - 1, Math.ceil((pointer.x + radius) / COLUMN));
        var carve = 65 * intensity * dt;

        for (var c = first; c <= last; c++) {
            var dx = (c + 0.5) * COLUMN - pointer.x;
            var falloff = 1 - Math.abs(dx) / radius;
            if (falloff <= 0) continue;
            var amount = carve * falloff * falloff;
            pile[c] = Math.max(0, pile[c] - amount);
        }

        var rate = (5 + intensity * 15) * (0.5 + Math.min(1, centerHeight / 24));
        sprayAccumulator += rate * dt;
        while (sprayAccumulator >= 1 && spray.length < 80) {
            spawnSpray(centerColumn, intensity);
            sprayAccumulator -= 1;
        }
        if (spray.length >= 80) sprayAccumulator = 0;
    }

    function updateSpray(dt) {
        for (var i = spray.length - 1; i >= 0; i--) {
            var particle = spray[i];
            particle.life -= dt;
            if (particle.life <= 0) {
                spray.splice(i, 1);
                continue;
            }
            particle.vy += 210 * dt;
            particle.vx *= Math.exp(-1.5 * dt);
            particle.x += particle.vx * dt;
            particle.y += particle.vy * dt;
        }
    }

    function spawnCatchBurst(x, y) {
        var count = 8;
        for (var i = 0; i < count; i++) {
            var angle = (TWO_PI * i) / count + randomBetween(-0.25, 0.25);
            var speed = randomBetween(35, 95);
            var life = randomBetween(0.3, 0.7);
            spray.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - randomBetween(5, 20),
                size: randomBetween(0.8, 1.8),
                alpha: randomBetween(0.65, 1),
                life: life,
                maxLife: life
            });
        }
        if (spray.length > 140) spray.splice(0, spray.length - 140);
    }

    function findFlakeAt(x, y) {
        var bestDistance = HIT_RADIUS * HIT_RADIUS;
        var found = null;

        for (var i = 0; i < flakes.length; i++) {
            var flake = flakes[i];
            var dx = flake.x - x;
            var dy = flake.y - y;
            var distance = dx * dx + dy * dy;
            if (distance > bestDistance) continue;

            var column = Math.max(0, Math.min(pile.length - 1, Math.floor(flake.x / COLUMN)));
            if (flake.y > height - pileHeightAt(column)) continue;

            bestDistance = distance;
            found = flake;
        }

        return found;
    }

    function isUiClick(event) {
        var target = event.target;
        if (!target || !target.closest) return false;
        return !!target.closest('a, button, input, select, textarea, label, img, .card, .feat, .support-card');
    }

    function scoreLevelFor(value) {
        var level = SCORE_LEVELS[0];
        for (var i = 1; i < SCORE_LEVELS.length; i++) {
            if (value >= SCORE_LEVELS[i].at) level = SCORE_LEVELS[i];
        }
        return level;
    }

    function applyScoreStyle() {
        if (!scorePanel) return;

        var level = scoreLevelFor(snowScore);
        scorePanel.style.setProperty('--score-color', level.color);
        scorePanel.style.setProperty('--score-border', level.border);
        scorePanel.style.setProperty('--score-glow', level.glow);
        scorePanel.setAttribute(
            'aria-label',
            'Snowflakes caught: ' + snowScore + '. Click falling snowflakes to collect them.'
        );
    }

    function updateSnowScore() {
        snowScore++;
        if (scoreValue) scoreValue.textContent = snowScore;
        if (scoreLabel && snowScore === 1) scoreLabel.textContent = 'Snowflakes caught';
        applyScoreStyle();

        if (scorePanel) {
            scorePanel.classList.remove('score-pop');
            void scorePanel.offsetWidth;
            scorePanel.classList.add('score-pop');
        }
    }

    function handleSnowClick(event) {
        if (stopped || event.detail === 0 || event.button !== 0) return;
        if (isUiClick(event)) return;

        var flake = findFlakeAt(event.clientX, event.clientY);
        if (!flake) return;

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        var x = flake.x;
        var y = flake.y;
        resetFlake(flake);
        hoveredFlake = null;
        spawnCatchBurst(x, y);
        updateSnowScore();
    }

    function updateMelt(now) {
        if (!melting && now >= nextMelt) {
            melting = true;
            meltStarted = now;
        }

        if (!melting) return;

        var progress = Math.min(1, (now - meltStarted) / MELT_DURATION);
        pileScale = Math.pow(1 - progress, 1.6);

        if (progress >= 1) {
            for (var i = 0; i < pile.length; i++) pile[i] = 0;
            pileScale = 1;
            melting = false;
            nextMelt = now + MELT_INTERVAL;
        }
    }

    function updateFlakes(dt) {
        var pushDamping = Math.exp(-2.7 * dt);
        var pointerDamping = Math.exp(-5 * dt);
        var hoverCandidate = null;
        var hoverDistance = HIT_RADIUS * HIT_RADIUS;
        var pointerSpeed = Math.sqrt(pointer.vx * pointer.vx + pointer.vy * pointer.vy);
        var breeze = Math.min(1, pointerSpeed / 500);
        pointer.vx *= pointerDamping;
        pointer.vy *= pointerDamping;

        for (var i = 0; i < flakes.length; i++) {
            var flake = flakes[i];

            flake.pushX *= pushDamping;
            flake.pushY *= pushDamping;
            flake.glow *= Math.exp(-5.5 * dt);

            if (pointer.active) {
                var pdx = flake.x - pointer.x;
                var pdy = flake.y - pointer.y;
                var distanceSq = pdx * pdx + pdy * pdy;

                if (distanceSq < hoverDistance) {
                    hoverDistance = distanceSq;
                    hoverCandidate = flake;
                }

                if (distanceSq < POINTER_RADIUS * POINTER_RADIUS) {
                    var distance = Math.sqrt(distanceSq);
                    var falloff = 1 - distance / POINTER_RADIUS;
                    var strength = falloff * falloff;

                    var safeDistance = Math.max(distance, 6);
                    var targetX = (pdx / safeDistance) * POINTER_PUSH * strength * breeze + pointer.vx * POINTER_FOLLOW * falloff;
                    var targetY = (pdy / safeDistance) * POINTER_PUSH * strength * breeze + pointer.vy * POINTER_FOLLOW * falloff;
                    var mix = Math.min(1, strength * dt * 12);

                    flake.pushX += (targetX - flake.pushX) * mix;
                    flake.pushY += (targetY - flake.pushY) * mix;

                    flake.pushX = Math.max(-MAX_PUSH, Math.min(MAX_PUSH, flake.pushX));
                    flake.pushY = Math.max(-MAX_PUSH, Math.min(MAX_PUSH, flake.pushY));

                    if (falloff > flake.glow) flake.glow = falloff * 0.85;
                }
            }

            flake.phase += flake.swaySpeed * dt;
            flake.y += (flake.speed + flake.pushY) * dt;
            flake.x += (Math.sin(flake.phase) * flake.sway + flake.pushX) * dt;

            if (flake.x < -10) {
                flake.x = width + 10;
            } else if (flake.x > width + 10) {
                flake.x = -10;
            }

            var column = Math.max(0, Math.min(pile.length - 1, Math.floor(flake.x / COLUMN)));
            var ground = height - pileHeightAt(column);

            if (flake.y + flake.r >= ground) {
                if (!melting) addToPile(flake);
                resetFlake(flake);
            }
        }

        hoveredFlake = hoverCandidate;
    }

    function drawFlakes() {
        for (var i = 0; i < flakes.length; i++) {
            var flake = flakes[i];

            if (flake.r > 1.8) {
                ctx.fillStyle = '#fff';
                ctx.globalAlpha = flake.alpha * 0.18;
                ctx.beginPath();
                ctx.arc(flake.x, flake.y, flake.r * 2.4, 0, TWO_PI);
                ctx.fill();
            }

            if (flake.glow > 0.02) {
                ctx.fillStyle = 'rgb(214, 236, 255)';
                ctx.globalAlpha = Math.min(0.6, flake.alpha * flake.glow * 0.55);
                ctx.beginPath();
                ctx.arc(flake.x, flake.y, flake.r * (2.2 + flake.glow * 1.8), 0, TWO_PI);
                ctx.fill();
            }

            ctx.fillStyle = '#fff';
            ctx.globalAlpha = Math.min(1, flake.alpha + flake.glow * 0.25);
            ctx.beginPath();
            ctx.arc(flake.x, flake.y, flake.r * (1 + flake.glow * 0.3), 0, TWO_PI);
            ctx.fill();

            if (pointer.active && flake === hoveredFlake) {
                ctx.globalAlpha = 0.75;
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(flake.x, flake.y, 10, 0, TWO_PI);
                ctx.stroke();
            }
        }

        ctx.globalAlpha = 1;
    }

    function drawSpray(context) {
        if (!spray.length) return;

        context.fillStyle = 'rgb(224, 242, 255)';
        for (var i = 0; i < spray.length; i++) {
            var particle = spray[i];
            context.globalAlpha = particle.alpha * (particle.life / particle.maxLife);
            context.beginPath();
            context.arc(particle.x, particle.y, particle.size, 0, TWO_PI);
            context.fill();
        }
        context.globalAlpha = 1;
    }

    function drawPile(context) {
        var tallest = 0;
        for (var i = 0; i < pile.length; i++) {
            if (pile[i] > tallest) tallest = pile[i];
        }
        if (tallest * pileScale < 0.4) return;

        context.beginPath();
        context.moveTo(0, height);

        var previousX = 0;
        var previousY = height - pileHeightAt(0);
        context.lineTo(previousX, previousY);

        for (var c = 1; c < pile.length; c++) {
            var x = c * COLUMN;
            var y = height - pileHeightAt(c);
            var midX = (previousX + x) / 2;
            var midY = (previousY + y) / 2;
            context.quadraticCurveTo(previousX, previousY, midX, midY);
            previousX = x;
            previousY = y;
        }

        context.lineTo(width, previousY);
        context.lineTo(width, height);
        context.closePath();

        var gradient = context.createLinearGradient(0, height - MAX_PILE, 0, height);
        gradient.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
        gradient.addColorStop(1, 'rgba(246, 251, 255, 0.98)');
        context.fillStyle = gradient;
        context.fill();
    }

    function render() {
        rebuildSmoothedPile();

        ctx.clearRect(0, 0, width, height);
        drawFlakes();

        bankCtx.clearRect(0, 0, width, height);
        drawSpray(bankCtx);
        drawPile(bankCtx);
    }

    function tick(now) {
        if (stopped || document.hidden) {
            frameId = 0;
            return;
        }

        if (!lastTime) lastTime = now;
        var dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        updateMelt(now);
        updateFlakes(dt);
        interactWithBank(dt);
        updateSpray(dt);
        render();

        frameId = window.requestAnimationFrame(tick);
    }

    function startSnow() {
        if (stopped || frameId || document.hidden) return;
        lastTime = 0;
        if (!nextMelt) nextMelt = performance.now() + MELT_INTERVAL;
        frameId = window.requestAnimationFrame(tick);
    }

    function stopSnow() {
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = 0;
    }

    function handleMotionChange() {
        stopped = motionQuery.matches;
        if (stopped) {
            stopSnow();
            spray.length = 0;
            sprayAccumulator = 0;
            ctx.clearRect(0, 0, width, height);
            bankCtx.clearRect(0, 0, width, height);
        } else {
            startSnow();
        }
    }

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            stopSnow();
        } else {
            startSnow();
        }
    });

    function handlePointerMove(event) {
        var now = performance.now();

        if (!pointer.active) {
            pointer.active = true;
            pointer.x = event.clientX;
            pointer.y = event.clientY;
            pointer.lastX = event.clientX;
            pointer.lastY = event.clientY;
            pointer.lastAt = now;
            pointer.vx = 0;
            pointer.vy = 0;
            return;
        }

        var elapsed = Math.max(8, now - pointer.lastAt);
        var limit = 1800;
        var vx = (event.clientX - pointer.lastX) / (elapsed / 1000);
        var vy = (event.clientY - pointer.lastY) / (elapsed / 1000);
        vx = Math.max(-limit, Math.min(limit, vx));
        vy = Math.max(-limit, Math.min(limit, vy));

        pointer.vx += (vx - pointer.vx) * 0.4;
        pointer.vy += (vy - pointer.vy) * 0.4;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        pointer.lastX = event.clientX;
        pointer.lastY = event.clientY;
        pointer.lastAt = now;
    }

    function deactivatePointer() {
        pointer.active = false;
        pointer.vx = 0;
        pointer.vy = 0;
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', function (event) {
        if (event.pointerType !== 'mouse') deactivatePointer();
    }, { passive: true });
    window.addEventListener('pointercancel', deactivatePointer, { passive: true });
    window.addEventListener('blur', deactivatePointer);
    document.documentElement.addEventListener('pointerleave', deactivatePointer);
    document.addEventListener('click', handleSnowClick, true);

    if (motionQuery.addEventListener) {
        motionQuery.addEventListener('change', handleMotionChange);
    } else if (motionQuery.addListener) {
        motionQuery.addListener(handleMotionChange);
    }

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(function () {
            setSize();
            render();
        }, 150);
    });

    setSize();
    applyScoreStyle();
    setupIcicles();
    if (!stopped) startSnow();
})();

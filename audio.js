/* ============================================================
   《七日》- 音频系统（Web Audio API 合成，无外部文件）
   背景音乐：黑紫诡异氛围 BGM
   音效：点击 / 掉纸条 / 跳吓 / 密码 / 解锁
   ============================================================ */
(function () {
  "use strict";

  var AudioSys = window.AudioSys = {};
  var ctx = null;
  var masterGain = null;
  var bgmNodes = null;
  var bgmOn = false;

  function ensureCtx() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.9;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === "suspended") { ctx.resume(); }
    return ctx;
  }

  function now() { return ctx ? ctx.currentTime : 0; }

  /* ---------- 基础合成器 ---------- */
  function tone(freq, dur, type, vol, delay, slideTo) {
    if (!ctx) return;
    var t = now() + (delay || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function noise(dur, vol, delay, type) {
    if (!ctx) return;
    var t = now() + (delay || 0);
    var len = Math.floor(ctx.sampleRate * dur);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol || 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    var filter = ctx.createBiquadFilter();
    filter.type = type || "lowpass";
    filter.frequency.value = type === "highpass" ? 2000 : 800;
    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(t);
  }

  /* ---------- 音效 ---------- */
  AudioSys.click = function () {
    ensureCtx();
    tone(880, 0.06, "sine", 0.12, 0);
  };

  AudioSys.noteDrop = function () {
    ensureCtx();
    // 纸条落下的轻响：下滑音 + 纸张摩擦
    tone(600, 0.15, "triangle", 0.15, 0, 200);
    noise(0.12, 0.12, 0.03, "highpass");
  };

  AudioSys.pwKey = function () {
    ensureCtx();
    tone(520, 0.08, "square", 0.08, 0);
  };

  AudioSys.pwWrong = function () {
    ensureCtx();
    tone(180, 0.25, "sawtooth", 0.18, 0, 120);
    tone(140, 0.3, "sawtooth", 0.15, 0.08, 90);
  };

  AudioSys.pwCorrect = function () {
    ensureCtx();
    tone(523, 0.15, "sine", 0.15, 0);
    tone(659, 0.15, "sine", 0.15, 0.12);
    tone(784, 0.25, "sine", 0.18, 0.24);
  };

  AudioSys.unlock = function () {
    ensureCtx();
    [523, 659, 784, 1046].forEach(function (f, i) {
      tone(f, 0.3, "sine", 0.16, i * 0.12);
    });
  };

  AudioSys.deny = function () {
    ensureCtx();
    tone(320, 0.12, "square", 0.12, 0, 200);
  };

  AudioSys.allow = function () {
    ensureCtx();
    tone(440, 0.1, "sine", 0.1, 0, 520);
  };

  /* ---------- 跳吓音效 ---------- */
  AudioSys.jumpscare = function (intensity) {
    ensureCtx();
    var v = intensity || 1;
    // 尖锐刺耳高频 + 低频轰鸣
    tone(1200, 0.18, "sawtooth", 0.22 * v, 0, 2400);
    tone(300, 0.25, "sawtooth", 0.2 * v, 0.03, 80);
    noise(0.3, 0.25 * v, 0, "highpass");
    // 心跳
    tone(60, 0.3, "sine", 0.3 * v, 0.05, 50);
  };

  AudioSys.glitchSfx = function () {
    ensureCtx();
    for (var i = 0; i < 6; i++) {
      tone(200 + Math.random() * 1800, 0.04, "square", 0.1, i * 0.04);
    }
    noise(0.2, 0.2, 0, "highpass");
  };

  /* ---------- 背景音乐（两首 mp3 直接循环播放） ----------
     注意：不能使用 createMediaElementSource 接入 Web Audio 增益图，
     因为在 file:// 协议下会触发 CORS 限制，浏览器对 MediaElementAudioSource
     输出全零（静音）。这里改用 audio 元素原生 volume 直接播放。
     mp3 已 loudnorm 到接近满幅，volume=1.0 即可清晰可闻。 */
  var bgmAudioA = null;  // 固定 audio 元素 A
  var bgmAudioB = null;  // 固定 audio 元素 B
  var bgmIndex = 0;      // 当前曲目索引
  var BGM_VOLUME = 1.0;  // 直接播放的音量（0~1）
  var BGM_SRCS = [
    "./assets/audio/bgm1.mp3",
    "./assets/audio/bgm2.mp3"
  ];

  // 创建一个固定 audio 元素（直接播放，不经 Web Audio 图）
  function buildBGMAudio(src) {
    var a = new Audio(src);
    a.loop = false;
    a.preload = "auto";
    a.volume = BGM_VOLUME;
    a.addEventListener("ended", function () {
      // 切到下一首，无限循环
      if (!bgmOn) return;
      bgmIndex = (bgmIndex + 1) % BGM_SRCS.length;
      playBGMByIndex();
    });
    a.addEventListener("error", function () {
      // 加载失败则跳过该首
      if (!bgmOn) return;
      bgmIndex = (bgmIndex + 1) % BGM_SRCS.length;
      playBGMByIndex();
    });
    return a;
  }

  function playBGMByIndex() {
    if (!bgmOn) return;
    var current = bgmIndex === 0 ? bgmAudioA : bgmAudioB;
    var other = bgmIndex === 0 ? bgmAudioB : bgmAudioA;
    if (other) { try { other.pause(); } catch (e) {} }
    if (current) {
      try { current.currentTime = 0; } catch (e) {}
      var p = current.play();
      if (p && p.catch) p.catch(function () {});
    }
  }

  AudioSys.startBGM = function () {
    ensureCtx();  // 仍然建立 AudioContext（音效需要），但 BGM 直接播放
    if (bgmOn) return;
    bgmOn = true;
    // 一次性建立两个 audio 元素
    if (!bgmAudioA) bgmAudioA = buildBGMAudio(BGM_SRCS[0]);
    if (!bgmAudioB) bgmAudioB = buildBGMAudio(BGM_SRCS[1]);
    bgmIndex = 0;
    playBGMByIndex();
  };

  AudioSys.stopBGM = function () {
    bgmOn = false;
    if (bgmAudioA) { try { bgmAudioA.pause(); } catch (e) {} }
    if (bgmAudioB) { try { bgmAudioB.pause(); } catch (e) {} }
  };

})();

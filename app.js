/* ============================================================
   《七日》ROOM酒店前台模拟器 —— 游戏主逻辑
   ============================================================ */
(function () {
  "use strict";

  var CHARACTERS = window.CHARACTERS || [];
  var TEXT = window.TEXT || {};
  var Audio = window.AudioSys || null;

  /* ---------- 密码收集存档 ---------- */
  var PW_KEY = "qiri_password_collection"; // { id: [pos0char, pos1char, pos2char] } 已收集的位数
  var UNLOCK_KEY = "qiri_unlocked_characters"; // 已解锁人物id数组
  var ATTEMPT_KEY = "qiri_pw_attempts"; // { date: "2026-12-21", used: 2 }

  function getCollected() {
    try { var raw = localStorage.getItem(PW_KEY); return raw ? JSON.parse(raw) : {}; }
    catch (e) { return {}; }
  }
  function saveCollected(map) {
    try { localStorage.setItem(PW_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function getUnlockedChars() {
    try { var raw = localStorage.getItem(UNLOCK_KEY); return raw ? JSON.parse(raw) : []; }
    catch (e) { return []; }
  }
  function saveUnlockedChars(list) {
    try { localStorage.setItem(UNLOCK_KEY, JSON.stringify(list)); } catch (e) {}
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }
  function getAttempts() {
    try {
      var raw = localStorage.getItem(ATTEMPT_KEY);
      var o = raw ? JSON.parse(raw) : { date: todayStr(), used: 0 };
      if (o.date !== todayStr()) o = { date: todayStr(), used: 0 };
      return o;
    } catch (e) { return { date: todayStr(), used: 0 }; }
  }
  function saveAttempts(o) {
    try { localStorage.setItem(ATTEMPT_KEY, JSON.stringify(o)); } catch (e) {}
  }

  /* ---------- 工具函数 ---------- */
  function $(id) { return document.getElementById(id); }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* ---------- 视图管理 ---------- */
  function showView(id) {
    var views = document.querySelectorAll(".view");
    for (var i = 0; i < views.length; i++) views[i].classList.remove("active");
    $(id).classList.add("active");
  }

  /* ---------- 数据索引 ---------- */
  var normals = CHARACTERS.filter(function (c) { return !c.isFake; });
  var fakes = CHARACTERS.filter(function (c) { return c.isFake; });
  var DUAL_IDS = ["F016", "F017", "F018", "F025", "F028"];
  function isDual(c) { return DUAL_IDS.indexOf(c.id) >= 0; }
  function hasDualImg(c) { return isDual(c); }
  function portraitPath(c, mag) {
    if (mag && hasDualImg(c)) return "./assets/portraits/" + c.id + "-放大镜版.webp";
    if (hasDualImg(c)) return "./assets/portraits/" + c.id + "-正常版.webp";
    return "./assets/portraits/" + c.id + ".webp";
  }

  /* ---------- 游戏状态 ---------- */
  var state = {
    day: 1,
    queue: [],
    queueIndex: 0,
    current: null,
    letFake: 0,
    denyNormal: 0,
    magnifierActive: false,
    usedIds: [],
    dayLetFake: 0,
    dayDenyNormal: 0,
    usedJumpscares: []  // 本局已触发过的跳吓效果类型，避免重复
  };

  /* ============================================================
     每天顾客调度
     ============================================================ */
  // 根据天数返回"已解锁"的破绽维度列表（未教过的类型不能出现）
  function unlockedDims(day) {
    // 教程顺序：第1天=订房信息，第2天=外貌，第3天=语言，第4天=物品，第5天=放大镜
    if (day <= 1) return ["订房信息"];
    if (day === 2) return ["订房信息", "外貌"];
    if (day === 3) return ["订房信息", "外貌", "语言"];
    if (day === 4) return ["订房信息", "外貌", "语言", "物品"];
    return ["订房信息", "外貌", "语言", "物品"];
  }

  // 判断某伪人在指定天是否"可合法出现"（其破绽维度必须已解锁）
  function fakeAllowed(c, day) {
    var unlocked = unlockedDims(day);
    // 第6、7天解锁全部类型
    if (day >= 5) return true;
    // 该伪人的所有破绽维度都必须在已解锁范围内（不能出现未教学过的破绽）
    var dims = c.flawDims || [];
    for (var i = 0; i < dims.length; i++) {
      if (unlocked.indexOf(dims[i]) < 0) return false;
    }
    return dims.length > 0;
  }

  function buildQueue(day) {
    var total = 5 + Math.floor(Math.random() * 4); // 5~8
    var used = state.usedIds;

    var mandatory = [];
    if (day === 1) {
      // 第1天：必出"订房信息"异常的伪人
      var infoFakes = fakes.filter(function (c) { return c.flawDims.indexOf("订房信息") >= 0 && used.indexOf(c.id) < 0; });
      if (infoFakes.length) mandatory.push(pick(infoFakes));
    } else if (day === 2) {
      // 第2天：必出"外貌"异常（低级）的伪人
      var lowApp = fakes.filter(function (c) {
        return c.flawDims.indexOf("外貌") >= 0 && c.flawLevel === "低级" && !isDual(c) && used.indexOf(c.id) < 0;
      });
      if (lowApp.length) mandatory.push(pick(lowApp));
    } else if (day === 3) {
      // 第3天：必出"语言"异常的伪人
      var langFakes = fakes.filter(function (c) { return c.flawDims.indexOf("语言") >= 0 && used.indexOf(c.id) < 0; });
      if (langFakes.length) mandatory.push(pick(langFakes));
    } else if (day === 4) {
      // 第4天：必出"物品"异常的伪人
      var itemFakes = fakes.filter(function (c) { return c.flawDims.indexOf("物品") >= 0 && used.indexOf(c.id) < 0; });
      if (itemFakes.length) mandatory.push(pick(itemFakes));
    } else if (day === 5) {
      // 第5天：必有需要放大镜观察的高级外貌伪人
      var dualFakes = fakes.filter(function (c) { return isDual(c) && used.indexOf(c.id) < 0; });
      if (dualFakes.length) mandatory.push(pick(dualFakes));
    }

    var remainCount = total - mandatory.length;
    var availableNormals = normals.filter(function (c) { return used.indexOf(c.id) < 0; });
    // 可用伪人：未用过、非必出、且其破绽维度已解锁（不能出现未教学过的类型）
    var availableFakes = fakes.filter(function (c) {
      return used.indexOf(c.id) < 0 && mandatory.indexOf(c) < 0 && fakeAllowed(c, day);
    });

    var extraFakeCount;
    if (day === 6 || day === 7) {
      extraFakeCount = Math.floor(Math.random() * (remainCount + 1));
    } else {
      extraFakeCount = Math.min(Math.floor(Math.random() * 3), remainCount, availableFakes.length);
    }
    extraFakeCount = Math.min(extraFakeCount, availableFakes.length);

    var extraNormals = shuffle(availableNormals).slice(0, remainCount - extraFakeCount);
    var extraFakes = shuffle(availableFakes).slice(0, extraFakeCount);

    var pool = shuffle(mandatory.concat(extraNormals, extraFakes));

    for (var i = 0; i < pool.length; i++) {
      if (used.indexOf(pool[i].id) < 0) used.push(pool[i].id);
    }
    return pool;
  }

  /* ============================================================
     结局判定（优先级 D > C > A > B）
     ============================================================ */
  function judgeEnding() {
    var lf = state.letFake;
    var dn = state.denyNormal;
    var total = state.usedIds.length;
    var errors = lf + dn;

    if (lf > 0 && dn > 0 && errors >= Math.ceil(total * 0.7)) return "D";
    if (lf > 0 && dn > 0 && errors >= 3) return "C";
    if (lf > 0 && dn === 0) return "A";
    if (dn > 0 && lf === 0) return "B";
    if (lf > 0 && dn > 0) return "C";
    return "good";
  }

  function getEndingText(key) {
    if (key === "good") return TEXT.endings.good;
    return pick(TEXT.endings[key]);
  }

  /* ---------- 结局图鉴存档 ---------- */
  var STORAGE_KEY = "room_hotel_unlocked_endings";
  function getUnlocked() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }
  function saveUnlocked(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function buildEndingList() {
    var list = [];
    list.push({ key: "good", type: "good", title: TEXT.endings.good.title, text: TEXT.endings.good.text });
    var cats = ["A", "B", "C", "D"];
    for (var i = 0; i < cats.length; i++) {
      var cat = cats[i];
      for (var j = 0; j < TEXT.endings[cat].length; j++) {
        list.push({ key: cat + j, type: "bad", title: TEXT.endings[cat][j].title, text: TEXT.endings[cat][j].text });
      }
    }
    return list;
  }

  /* ============================================================
     游戏流程
     ============================================================ */
  function startNewGame() {
    state = {
      day: 1, queue: [], queueIndex: 0, current: null,
      letFake: 0, denyNormal: 0, magnifierActive: false,
      usedIds: [], dayLetFake: 0, dayDenyNormal: 0, usedJumpscares: []
    };
    showIntro();
  }

  function showIntro() {
    showView("view-intro");
    $("intro-text").innerHTML = TEXT.intro.replace(/\n/g, "<br>");
  }

  function enterDay(day) {
    state.day = day;
    state.queue = buildQueue(day);
    state.queueIndex = 0;
    state.dayLetFake = 0;
    state.dayDenyNormal = 0;
    state.current = null;
    showView("view-game");
    updateTopbar();

    if (day >= 1 && day <= 5 && TEXT.tutorial[day]) {
      showNote(day);
    } else {
      nextCustomer();
    }
  }

  function showNote(day) {
    var t = TEXT.tutorial[day];
    var html = '<div class="note-title">' + t.title + '</div>';
    html += '<div class="note-body">' + t.content.replace(/\n/g, "<br>") + '</div>';
    html += '<div class="note-riki">RIKI 附言：' + t.riki + '</div>';
    $("note-paper").innerHTML = html;
    $("modal-note").classList.add("show");
    $("btn-note-close").onclick = function () {
      $("modal-note").classList.remove("show");
      nextCustomer();
    };
  }

  function nextCustomer() {
    if (state.queueIndex >= state.queue.length) {
      endDay();
      return;
    }
    state.current = state.queue[state.queueIndex];
    state.queueIndex++;
    state.magnifierActive = false;
    hideMagnifier();
    renderCustomer();
    updateTopbar();
  }

  function renderCustomer() {
    var c = state.current;
    var wrap = $("customer-wrap");
    var img = $("customer-img");
    var mag = $("customer-img-mag");
    var bubble = $("speech-bubble");
    bubble.classList.remove("show");

    img.src = portraitPath(c, false);
    if (hasDualImg(c)) {
      mag.src = portraitPath(c, true);
      mag.style.opacity = "0";
      mag.style.clipPath = "circle(0px at 50% 50%)";
    } else {
      mag.style.opacity = "0";
    }

    if (c.id === "F003") {
      wrap.classList.add("shaking");
    } else {
      wrap.classList.remove("shaking");
    }

    // 入场：始终从左侧进入，停在中间（放慢速度）
    wrap.classList.remove("entered", "entering", "leaving");
    img.style.transition = "none";
    img.style.left = "-130%";
    void img.offsetWidth; // 强制回流，确保初始位置生效
    img.style.transition = "left 1.8s cubic-bezier(0.22, 1, 0.36, 1)";
    img.style.left = "0";
    wrap.classList.add("entered");

    setTimeout(function () {
      showSpeech(c.opening);
    }, 1800);
  }

  function showSpeech(text) {
    $("speech-text").textContent = text;
    $("speech-bubble").classList.add("show");
  }

  function updateTopbar() {
    $("game-day-label").textContent = "第 " + state.day + " 天";
  }

  /* ============================================================
     工具按钮
     ============================================================ */
  function openComputer() {
    var c = state.current;
    if (!c) return;
    var rows = [
      ["姓名", c.name], ["性别", c.gender], ["年龄", c.age],
      ["职业", c.job], ["证件号", c.idnum], ["手机号", c.phone],
      ["预订房型", c.room], ["预订天数", c.days + " 天"], ["备注", c.note || "无"]
    ];
    var html = "";
    for (var i = 0; i < rows.length; i++) {
      html += '<div class="info-row"><span class="label">' + rows[i][0] + '</span><span class="value">' + rows[i][1] + '</span></div>';
    }
    $("info-table").innerHTML = html;
    $("modal-computer").classList.add("show");
  }

  function openItems() {
    var c = state.current;
    if (!c) return;
    $("items-content").textContent = c.items;
    $("modal-items").classList.add("show");
  }

  function openRegister() {
    var c = state.current;
    if (!c) return;
    $("register-name").textContent = c.name;
    $("modal-register").classList.add("show");
  }

  function toggleMagnifier() {
    if (!state.current) return;
    state.magnifierActive = !state.magnifierActive;
    if (state.magnifierActive) {
      $("tool-magnifier").classList.add("active");
      $("magnifier-lens").classList.add("show");
      document.body.style.cursor = "none";
    } else {
      $("tool-magnifier").classList.remove("active");
      $("magnifier-lens").classList.remove("show");
      document.body.style.cursor = "";
      var mag = $("customer-img-mag");
      mag.style.opacity = "0";
      mag.style.clipPath = "circle(0px at 50% 50%)";
    }
  }
  function hideMagnifier() {
    state.magnifierActive = false;
    $("tool-magnifier").classList.remove("active");
    $("magnifier-lens").classList.remove("show");
    document.body.style.cursor = "";
  }

  function makeDecision(allow) {
    var c = state.current;
    if (!c) return;
    $("modal-register").classList.remove("show");

    var correct = (c.isFake && !allow) || (!c.isFake && allow);
    if (!correct) {
      if (c.isFake) { state.letFake++; state.dayLetFake++; }
      else { state.denyNormal++; state.dayDenyNormal++; }
    }

    // 音效
    if (Audio) {
      if (allow) Audio.allow();
      else Audio.deny();
    }

    // 办理入住成功 -> 掉落密码纸条
    if (allow) {
      exitCustomer(function () {
        dropPasswordNote(c, function () {
          nextCustomer();
        });
      });
      return;
    }

    // 拒绝入住：若为伪人，先让其离场，离场后延迟触发跳吓
    if (!allow && c.isFake) {
      exitCustomer(function () {
        scheduleJumpscare(c, function () {
          nextCustomer();
        });
      });
      return;
    }

    // 拒绝正常人：正常离场
    exitCustomer(function () {
      nextCustomer();
    });
  }

  function exitCustomer(callback) {
    var img = $("customer-img");
    var bubble = $("speech-bubble");
    bubble.classList.remove("show");
    hideMagnifier();
    img.style.transition = "left 0.8s cubic-bezier(0.55, 0, 0.68, 0.19)";
    img.style.left = "130%";
    setTimeout(function () {
      if (callback) callback();
    }, 800);
  }

  /* ============================================================
     密码纸条掉落系统
     ============================================================ */
  // 同一人物第1/2/3次放行分别掉密码第1/2/3位，第4次起不掉
  function dropPasswordNote(c, callback) {
    var collected = getCollected();
    var arr = collected[c.id] || [null, null, null];
    // 找第一个未收集的位
    var idx = -1;
    for (var i = 0; i < 3; i++) {
      if (!arr[i]) { idx = i; break; }
    }

    if (idx < 0) {
      // 三段已集齐，不再掉纸条
      if (callback) callback();
      return;
    }

    var digit = c.password[idx];
    arr[idx] = digit;
    collected[c.id] = arr;
    saveCollected(collected);

    // 显示纸条
    var posName = ["第一位", "第二位", "第三位"][idx];
    $("pw-note-paper").innerHTML =
      '<div class="pwn-label">客 人 留 下 的 纸 条</div>' +
      '<div class="pwn-digit">' + digit + '</div>' +
      '<div class="pwn-pos">密码的' + posName + '</div>';
    $("modal-password-note").classList.add("show");

    if (Audio) Audio.noteDrop();

    $("btn-pw-note-close").onclick = function () {
      $("modal-password-note").classList.remove("show");
      if (Audio) Audio.click();
      // 检查是否集齐三段
      if (arr[0] && arr[1] && arr[2]) {
        // 集齐但不自动解锁，玩家需在图鉴输入密码
      }
      if (callback) callback();
    };
  }

  /* ============================================================
     跳吓系统
     ============================================================ */
  // 拒绝伪人后，在人物离场后延迟触发跳吓（约25%概率）
  var JUMPSCARE_TYPES = ["black", "white", "face", "glitch", "blood", "crack", "text", "eye", "hang", "crawl", "hands", "corrupt", "distort", "countdown", "blink"]; // 15种，本局不重复
  var JUMPSCARE_TEXTS = [
    "你 看 见 了",
    "别 回 头",
    "我 不 是 人",
    "第 七 天",
    "我 会 回 来 的",
    "你 认 错 人 了"
  ];

  function scheduleJumpscare(c, callback) {
    // 随机触发：可能触发也可能不触发（约 30% 概率）
    if (Math.random() > 0.3) {
      if (callback) callback();
      return;
    }
    // 延迟 1~2 秒，在人物完全离场、玩家放松警惕的瞬间触发
    var delay = 1000 + Math.random() * 1000;
    setTimeout(function () {
      playJumpscare(c, callback);
    }, delay);
  }

  function playJumpscare(c, callback) {
    var el = $("jumpscare");
    var flash = $("js-flash");
    var face = $("js-face");
    var glitch = $("js-glitch");
    var blood = $("js-blood");
    var crack = $("js-crack");
    var jstext = $("js-text");
    var eye = $("js-eye");
    var hang = $("js-hang");
    var hangImg = $("js-hang-img");
    var hands = $("js-hands");
    var corrupt = $("js-corrupt");
    var countdown = $("js-countdown");

    // 从本局未用过的效果中随机挑选一种（本局不重复）
    var available = [];
    for (var t = 0; t < JUMPSCARE_TYPES.length; t++) {
      if (state.usedJumpscares.indexOf(JUMPSCARE_TYPES[t]) < 0) available.push(JUMPSCARE_TYPES[t]);
    }
    if (available.length === 0) {
      state.usedJumpscares = [];
      available = JUMPSCARE_TYPES.slice();
    }
    var type = pick(available);
    state.usedJumpscares.push(type);

    // 重置所有元素
    flash.className = "js-flash";
    flash.style.animation = "none";
    flash.style.opacity = "0";
    face.style.animation = "none";
    face.style.opacity = "0";
    face.style.filter = "none";
    glitch.className = "js-glitch";
    glitch.style.animation = "none";
    glitch.style.opacity = "0";
    blood.style.animation = "none";
    blood.style.opacity = "0";
    crack.style.animation = "none";
    crack.style.opacity = "0";
    jstext.style.animation = "none";
    jstext.style.opacity = "0";
    jstext.textContent = "";
    eye.style.animation = "none";
    eye.style.opacity = "0";
    hang.style.animation = "none";
    hang.style.opacity = "0";
    hangImg.src = "";
    hands.style.animation = "none";
    hands.style.opacity = "0";
    hands.innerHTML = "";
    corrupt.style.animation = "none";
    corrupt.style.opacity = "0";
    countdown.style.animation = "none";
    countdown.style.opacity = "0";
    countdown.textContent = "";

    el.classList.add("active");
    if (Audio) Audio.jumpscare(1);

    var duration = 2000 + Math.random() * 1000; // 每个效果持续 2~3 秒
    var ds = (duration / 1000).toFixed(1) + "s"; // 动画时长（秒），与效果持续同步

    switch (type) {
      case "black": // 纯黑屏爆闪 + 红字
        flash.style.animation = "jsBlack " + ds + " ease both";
        jstext.textContent = JUMPSCARE_TEXTS[Math.floor(Math.random() * JUMPSCARE_TEXTS.length)];
        jstext.style.animation = "jsTextIn " + ds + " 0.1s ease both";
        break;
      case "white": // 纯白屏爆闪（高频闪烁）
        flash.className = "js-flash white";
        flash.style.animation = "jsStrobe " + ds + " ease both";
        if (Audio) Audio.glitchSfx();
        break;
      case "face": // 立绘突脸（当前伪人的脸），带抖动（唯一贴脸效果）
        face.src = portraitPath(c, false);
        face.style.animation = "jsFaceSlam " + ds + " ease both";
        if (Audio) Audio.jumpscare(1.2);
        break;
      case "glitch": // 乱码花屏 + 文字
        glitch.className = "js-glitch rgb";
        glitch.style.animation = "jsGlitch " + ds + " ease both";
        if (Audio) Audio.glitchSfx();
        jstext.textContent = JUMPSCARE_TEXTS[Math.floor(Math.random() * JUMPSCARE_TEXTS.length)];
        jstext.style.animation = "jsTextIn " + ds + " ease both";
        break;
      case "blood": // 满屏流血（血幕倾泻，持续压迫）
        blood.style.animation = "jsBloodSlam " + ds + " ease both";
        if (Audio) Audio.jumpscare(1.1);
        break;
      case "crack": // 玻璃碎裂（蛛网裂纹突现）
        crack.style.animation = "jsCrackSlam " + ds + " ease both";
        if (Audio) Audio.glitchSfx();
        break;
      case "text": // 纯文字恐怖提示（配合黑底微闪）
        flash.style.animation = "jsBlack " + ds + " ease both";
        jstext.textContent = JUMPSCARE_TEXTS[Math.floor(Math.random() * JUMPSCARE_TEXTS.length)];
        jstext.style.animation = "jsTextIn " + ds + " ease both";
        if (Audio) Audio.jumpscare(1.1);
        break;
      case "eye": // A 瞳孔特写（血丝巨眼逼近+眨动）
        flash.style.animation = "jsBlack " + ds + " ease both";
        eye.style.animation = "jsEyeIn " + ds + " ease both";
        if (Audio) Audio.jumpscare(1.2);
        break;
      case "hang": // B 倒挂人形（当前人物立绘倒立从顶部垂落+摆动）
        flash.style.animation = "jsDim " + ds + " ease both";
        hangImg.src = portraitPath(c, false);
        hang.style.animation = "jsHangIn " + ds + " ease both";
        if (Audio) Audio.jumpscare(1.2);
        break;
      case "crawl": // C 尸脸爬行（人脸从下方爬上来）
        flash.style.animation = "jsBlack " + ds + " ease both";
        face.src = portraitPath(c, false);
        face.style.animation = "jsCrawlIn " + ds + " ease both";
        if (Audio) Audio.jumpscare(1.2);
        break;
      case "hands": // D 满屏鬼手（苍白的手从四周伸出）
        spawnHands(duration);
        if (Audio) Audio.jumpscare(1.1);
        break;
      case "corrupt": // E 屏幕腐蚀（黑洞蔓延）
        corrupt.style.animation = "jsCorruptIn " + ds + " ease both";
        if (Audio) Audio.glitchSfx();
        break;
      case "distort": // F 扭曲人脸（当前伪人脸拉伸变形）
        face.src = portraitPath(c, false);
        face.style.animation = "jsFaceDistort " + ds + " ease both";
        if (Audio) Audio.jumpscare(1.2);
        break;
      case "countdown": // G 倒计时（血红数字 3·2·1）
        flash.style.animation = "jsBlack " + ds + " ease both";
        runCountdown();
        if (Audio) Audio.jumpscare(1.1);
        break;
      case "blink": // H 人脸瞬移（伪人脸在多位置闪现）
        face.src = portraitPath(c, false);
        face.style.animation = "jsFaceBlink " + ds + " ease both";
        if (Audio) Audio.glitchSfx();
        break;
    }

    // 恐怖效果结束后恢复
    setTimeout(function () {
      el.classList.remove("active");
      flash.style.animation = "none";
      flash.style.opacity = "0";
      face.style.animation = "none";
      face.style.opacity = "0";
      face.style.filter = "none";
      glitch.style.animation = "none";
      glitch.style.opacity = "0";
      blood.style.animation = "none";
      blood.style.opacity = "0";
      crack.style.animation = "none";
      crack.style.opacity = "0";
      jstext.style.animation = "none";
      jstext.style.opacity = "0";
      eye.style.animation = "none";
      eye.style.opacity = "0";
      hang.style.animation = "none";
      hang.style.opacity = "0";
      hands.style.animation = "none";
      hands.style.opacity = "0";
      hands.innerHTML = "";
      corrupt.style.animation = "none";
      corrupt.style.opacity = "0";
      countdown.style.animation = "none";
      countdown.style.opacity = "0";
      countdown.textContent = "";
      if (callback) callback();
    }, duration);
  }

  /* ---------- D 满屏鬼手：用写实鬼手图，姿态位置角度各异 ---------- */
  function spawnHands(duration) {
    var hands = $("js-hands");
    var hds = (duration / 1000).toFixed(1) + "s";
    hands.style.animation = "jsHandsIn " + hds + " ease both";
    // 每只手：水平位置%、从底/顶/左/右伸入、旋转角、大小、镜像
    var configs = [
      { left: 3,  edge: "bottom", rot: -18, scale: 1.0,  flip: false },
      { left: 15, edge: "top",    rot: 12,  scale: 0.85, flip: true  },
      { left: 27, edge: "bottom", rot: 25,  scale: 0.7,  flip: true  },
      { left: 39, edge: "top",    rot: -30, scale: 0.95, flip: false },
      { left: 51, edge: "bottom", rot: 8,   scale: 1.1,  flip: false },
      { left: 63, edge: "top",    rot: -15, scale: 0.75, flip: true  },
      { left: 75, edge: "bottom", rot: 20,  scale: 0.9,  flip: true  },
      { left: 88, edge: "top",    rot: -25, scale: 1.05, flip: false },
      { left: 6,  edge: "left",   rot: 60,  scale: 0.8,  flip: false },
      { left: 92, edge: "right",  rot: -60, scale: 0.8,  flip: true  },
      { left: 45, edge: "bottom", rot: -35, scale: 0.65, flip: true  },
      { left: 22, edge: "left",   rot: -50, scale: 0.7,  flip: true  },
      { left: 80, edge: "right",  rot: 45,  scale: 0.7,  flip: false },
      { left: 57, edge: "top",    rot: 22,  scale: 0.6,  flip: false }
    ];
    for (var i = 0; i < configs.length; i++) {
      (function (cfg, idx) {
        var hand = document.createElement("div");
        hand.className = "js-hand";
        hand.style.left = cfg.left + "%";
        var inner = document.createElement("img");
        inner.className = "js-hand-img";
        inner.src = "./assets/jumpscare/hand.webp";
        // 旋转 + 镜像都放到内层 img，避免被进入动画的 transform 覆盖
        var imgTransform = "";
        if (cfg.flip) imgTransform += "scaleX(-1) ";
        if (cfg.edge === "top") imgTransform += "rotate(" + cfg.rot + "deg) scaleY(-1)";
        else if (cfg.edge === "left") imgTransform += "rotate(" + (cfg.rot + 90) + "deg)";
        else if (cfg.edge === "right") imgTransform += "rotate(" + (cfg.rot - 90) + "deg)";
        else imgTransform += "rotate(" + cfg.rot + "deg)";
        inner.style.transform = imgTransform;
        hand.appendChild(inner);
        // 尺寸
        hand.style.width = (110 * cfg.scale) + "px";
        // 初始定位：直接定位在屏幕内各边缘，靠动画淡入 + 轻微移动制造"伸入"感
        if (cfg.edge === "top") {
          hand.style.top = (5 + idx * 3) + "%";
          hand.style.bottom = "auto";
        } else if (cfg.edge === "left") {
          hand.style.left = (2 + idx * 1.5) + "%";
          hand.style.bottom = "auto";
          hand.style.top = (15 + idx * 5) + "%";
        } else if (cfg.edge === "right") {
          hand.style.left = "auto";
          hand.style.right = (2 + idx * 1.5) + "%";
          hand.style.bottom = "auto";
          hand.style.top = (12 + idx * 5) + "%";
        } else { // bottom
          hand.style.bottom = (8 + idx * 2) + "%";
          hand.style.top = "auto";
        }
        hand.style.animation = "jsHandRise " + hds + " " + (idx * 0.05) + "s ease both";
        hands.appendChild(hand);
      })(configs[i], i);
    }
  }

  /* ---------- G 倒计时：3·2·1 ---------- */
  function runCountdown() {
    var cd = $("js-countdown");
    var nums = ["3", "2", "1"];
    var idx = 0;
    cd.style.animation = "jsCountIn 0.6s ease both";
    cd.textContent = nums[0];
    var timer = setInterval(function () {
      idx++;
      if (idx >= nums.length) {
        clearInterval(timer);
        cd.style.opacity = "0";
        return;
      }
      cd.style.animation = "none";
      void cd.offsetWidth;
      cd.style.animation = "jsCountIn 0.6s ease both";
      cd.textContent = nums[idx];
    }, 600);
  }

  /* ============================================================
     每日结束 + 跨日黑屏流程
     ============================================================ */
  // 跨日过渡：黑屏显示"第 X 天"，3 秒后自动进入下一天，点击屏幕任意处立即跳过
  var dayTransitionSkip = null; // 当前跨日过渡的点击跳过处理器（用于防重复绑定）

  function showDayTransition(nextDay) {
    showBlackoutPlain("第 " + nextDay + " 天");
    var box = $("blackout");
    var done = false;

    // 进入下一天（无论自动还是点击，只执行一次）
    function proceed() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (dayTransitionSkip) {
        box.removeEventListener("click", dayTransitionSkip);
        dayTransitionSkip = null;
      }
      hideBlackoutDialog();
      enterDay(nextDay);
    }

    // 3 秒后自动进入
    var timer = setTimeout(proceed, 3000);

    // 延迟绑定点击跳过，避免"确定"按钮的点击事件冒泡立即触发跳过
    setTimeout(function () {
      if (done) return;
      dayTransitionSkip = function () { proceed(); };
      box.addEventListener("click", dayTransitionSkip);
    }, 0);
  }

  function endDay() {
    // 今日工作总结文案（带"确定"按钮）
    var content = getDayEval();
    showBlackoutDialog(content, function () {
      hideBlackoutDialog();
      var nextDay = state.day + 1;
      if (nextDay > 7) {
        // 七天后：显示"管理员正在评估你的工作能力"，3秒后进结局
        showBlackoutPlain("管理员正在评估你的工作能力");
        setTimeout(function () {
          hideBlackoutDialog();
          showEnding();
        }, 3000);
      } else {
        // 跨日过渡：黑屏"第 X 天" -> 3 秒自动 / 点击跳过
        showDayTransition(nextDay);
      }
    });
  }

  function getDayEval() {
    var evalText;
    if (state.dayLetFake === 0 && state.dayDenyNormal === 0) evalText = pick(TEXT.rikiEval.perfect);
    else if (state.dayLetFake > 0 && state.dayDenyNormal > 0) evalText = pick(TEXT.rikiEval.mixed);
    else if (state.dayLetFake > 0) evalText = state.dayLetFake >= 2 ? pick(TEXT.rikiEval.letFakeMany) : pick(TEXT.rikiEval.letFake1);
    else if (state.dayDenyNormal > 0) evalText = state.dayDenyNormal >= 2 ? pick(TEXT.rikiEval.denyNormalMany) : pick(TEXT.rikiEval.denyNormal1);
    else evalText = pick(TEXT.rikiEval.perfect);

    return "今日工作总结\n\n" + evalText + "\n\n—— RIKI";
  }

  /* ---------- 黑屏过渡层 ---------- */
  function showBlackoutDialog(text, onConfirm) {
    var box = $("blackout");
    var dialog = $("blackout-dialog");
    var textEl = $("blackout-text");
    var btn = $("blackout-btn");
    textEl.textContent = text;
    textEl.className = "blackout-text";
    btn.style.display = "block";
    dialog.style.display = "flex";
    box.classList.remove("fade-in");
    void box.offsetWidth;
    box.classList.add("show", "fade-in");

    btn.onclick = function (e) {
      // 阻止冒泡，避免"确定"按钮的点击冒泡到 #blackout 触发跨日跳过
      if (e && e.stopPropagation) e.stopPropagation();
      if (onConfirm) onConfirm();
    };
  }

  function showBlackoutPlain(text) {
    var box = $("blackout");
    var dialog = $("blackout-dialog");
    var textEl = $("blackout-text");
    var btn = $("blackout-btn");
    textEl.textContent = text;
    textEl.className = "blackout-text plain";
    // 纯文字过渡（跨日"第X天"、评估中）一律无按钮
    btn.style.display = "none";
    btn.onclick = null;
    dialog.style.display = "flex";
    box.classList.remove("fade-in");
    void box.offsetWidth;
    box.classList.add("show", "fade-in");
  }

  function hideBlackoutDialog() {
    $("blackout").classList.remove("show", "fade-in");
    $("blackout-dialog").style.display = "none";
  }

  function showEnding() {
    var key = judgeEnding();
    var ending = getEndingText(key);
    $("ending-title").textContent = ending.title;
    $("ending-text").textContent = ending.text;
    $("modal-ending").classList.add("show");

    var fullList = buildEndingList();
    var unlocked = getUnlocked();
    var targetKey = null;
    if (key === "good") targetKey = "good";
    else {
      for (var i = 0; i < fullList.length; i++) {
        if (fullList[i].title === ending.title) { targetKey = fullList[i].key; break; }
      }
    }
    if (targetKey && unlocked.indexOf(targetKey) < 0) {
      unlocked.push(targetKey);
      saveUnlocked(unlocked);
    }
  }

  /* ============================================================
     结局图鉴（窄条样式）
     ============================================================ */
  function openGallery() {
    var list = buildEndingList();
    var unlocked = getUnlocked();
    var listEl = $("gallery-list");
    listEl.innerHTML = "";

    var unlockedCount = 0;
    for (var i = 0; i < list.length; i++) {
      if (unlocked.indexOf(list[i].key) >= 0) unlockedCount++;
    }
    $("gallery-progress").textContent = unlockedCount + " / " + list.length;

    for (var j = 0; j < list.length; j++) {
      (function (item) {
        var isUnlocked = unlocked.indexOf(item.key) >= 0;
        var row = document.createElement("div");
        row.className = "gallery-item" + (isUnlocked ? " unlocked" : " locked") + (isUnlocked ? (" " + item.type) : "");
        var name = isUnlocked ? item.title : "？？？";
        row.innerHTML = '<span class="gi-dot"></span><span class="gi-name">' + name + '</span>';
        if (isUnlocked) {
          row.addEventListener("click", function () { showEndingDetail(item); });
        }
        listEl.appendChild(row);
      })(list[j]);
    }
    showView("view-gallery");
  }

  function showEndingDetail(item) {
    var d = document.createElement("div");
    d.id = "modal-ending-detail";
    d.innerHTML = '<div class="ending-detail-panel">' +
      '<div class="ed-title">' + item.title + '</div>' +
      '<div class="ed-text">' + item.text.replace(/\n/g, "<br>") + '</div>' +
      '<div class="ed-close">关闭</div>' +
      '</div>';
    document.body.appendChild(d);
    d.classList.add("show");
    d.querySelector(".ed-close").addEventListener("click", function () { d.remove(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.remove(); });
  }

  /* ============================================================
     人物图鉴（两页 + 密码解锁）
     ============================================================ */
  var charDetailTarget = null; // 当前详情页的人物
  var charDetailPage = 0; // 0=信息 1=立绘
  var pwTargetId = null; // 当前密码输入对应的人物id

  function openCharacters() {
    var unlocked = getUnlockedChars();
    var collected = getCollected();
    var grid = $("characters-grid");
    grid.innerHTML = "";

    var unlockedCount = 0;
    for (var i = 0; i < CHARACTERS.length; i++) {
      if (unlocked.indexOf(CHARACTERS[i].id) >= 0) unlockedCount++;
    }
    $("characters-progress").textContent = unlockedCount + " / " + CHARACTERS.length;

    for (var j = 0; j < CHARACTERS.length; j++) {
      (function (c) {
        var isUnlocked = unlocked.indexOf(c.id) >= 0;
        var card = document.createElement("div");
        card.className = "char-card" + (isUnlocked ? " unlocked" : " locked");
        // 无论是否解锁，都直接显示人物名字（不显示锁图标 / ？？？）
        card.innerHTML = '<div class="cc-name">' + c.name + '</div>';
        card.addEventListener("click", function () {
          if (Audio) Audio.click();
          if (isUnlocked) {
            showCharacterDetail(c.id);
          } else {
            openPassword(c.id);
          }
        });
        grid.appendChild(card);
      })(CHARACTERS[j]);
    }
    showView("view-characters");
  }

  function showCharacterDetail(id) {
    var c = null;
    for (var i = 0; i < CHARACTERS.length; i++) {
      if (CHARACTERS[i].id === id) { c = CHARACTERS[i]; break; }
    }
    if (!c) return;
    charDetailTarget = c;
    charDetailPage = 0;
    $("detail-name").textContent = c.name;
    renderDetailPage();
    showView("view-character-detail");
  }

  function renderDetailPage() {
    var c = charDetailTarget;
    var body = $("detail-body");
    $("detail-pager").textContent = (charDetailPage + 1) + " / 2";

    // tabs 高亮
    var tabs = document.querySelectorAll(".detail-tab");
    for (var i = 0; i < tabs.length; i++) {
      if (parseInt(tabs[i].getAttribute("data-page")) === charDetailPage) tabs[i].classList.add("active");
      else tabs[i].classList.remove("active");
    }

    if (charDetailPage === 0) {
      // 信息页
      var rows = [
        ["姓名", c.name], ["性别", c.gender], ["年龄", c.age],
        ["职业", c.job], ["证件号", c.idnum], ["手机号", c.phone],
        ["预订房型", c.room], ["预订天数", c.days + " 天"], ["备注", c.note || "无"]
      ];
      var html = '<div class="db-info">';
      for (var r = 0; r < rows.length; r++) {
        html += '<div class="info-row"><span class="label">' + rows[r][0] + '</span><span class="value">' + rows[r][1] + '</span></div>';
      }
      html += '</div>';
      body.innerHTML = html;
    } else {
      // 立绘页
      body.innerHTML = '<img class="db-portrait" src="' + portraitPath(c, false) + '" alt="' + c.name + '">';
    }
  }

  function switchDetailPage(p) {
    if (charDetailPage === p) return;
    charDetailPage = p;
    if (Audio) Audio.click();
    renderDetailPage();
  }

  /* ---------- 密码输入 ---------- */
  var PW_KEYS = ["1","2","3","4","5","6","7","8","9","∞","#","*","?","½","@","×","!","~","0","⌫"];

  function openPassword(id) {
    var attempts = getAttempts();
    if (attempts.used >= 3) {
      // 当天已锁死
      $("password-hint").textContent = "今日密码尝试次数已用完，请明日再来。";
      $("password-attempts").textContent = "已锁定 · 明日重置";
      $("password-slots").style.display = "none";
      $("password-keys").style.display = "none";
      $("btn-pw-confirm").style.display = "none";
      pwTargetId = null;
    } else {
      pwTargetId = id;
      var collected = getCollected();
      var arr = collected[id] || [null, null, null];
      var got = 0;
      for (var i = 0; i < 3; i++) if (arr[i]) got++;
      $("password-hint").innerHTML = "已收集 " + got + " / 3 位密码<br>输入完整的三位密码解锁人物";
      $("password-attempts").textContent = "剩余尝试次数：" + (3 - attempts.used);
      $("password-slots").style.display = "flex";
      $("password-keys").style.display = "grid";
      $("btn-pw-confirm").style.display = "block";
    }

    // 清空输入
    clearPwSlots();
    buildPwKeys();
    $("modal-password").classList.add("show");
  }

  function clearPwSlots() {
    var slots = document.querySelectorAll(".pw-slot");
    for (var i = 0; i < slots.length; i++) slots[i].value = "";
    slots[0].focus();
  }

  function buildPwKeys() {
    var keysEl = $("password-keys");
    keysEl.innerHTML = "";
    for (var i = 0; i < PW_KEYS.length; i++) {
      (function (k) {
        var btn = document.createElement("button");
        if (k === "⌫") { btn.className = "pw-key del"; btn.textContent = "⌫"; }
        else { btn.className = "pw-key"; btn.textContent = k; }
        btn.addEventListener("click", function () {
          if (Audio) Audio.pwKey();
          handlePwKey(k);
        });
        keysEl.appendChild(btn);
      })(PW_KEYS[i]);
    }
  }

  function handlePwKey(k) {
    var slots = document.querySelectorAll(".pw-slot");
    if (k === "⌫") {
      // 删除最后一个
      for (var i = 2; i >= 0; i--) {
        if (slots[i].value) { slots[i].value = ""; return; }
      }
      return;
    }
    // 填入第一个空位
    for (var j = 0; j < 3; j++) {
      if (!slots[j].value) { slots[j].value = k; break; }
    }
  }

  function confirmPassword() {
    if (!pwTargetId) return;
    var slots = document.querySelectorAll(".pw-slot");
    var input = "";
    for (var i = 0; i < 3; i++) input += slots[i].value;
    if (input.length < 3) {
      $("password-attempts").textContent = "请输入完整的三位密码";
      return;
    }

    // 找人物
    var c = null;
    for (var i = 0; i < CHARACTERS.length; i++) {
      if (CHARACTERS[i].id === pwTargetId) { c = CHARACTERS[i]; break; }
    }
    if (!c) return;

    var correct = c.password.join("");
    if (input === correct) {
      // 正确，解锁
      if (Audio) Audio.pwCorrect();
      var unlocked = getUnlockedChars();
      if (unlocked.indexOf(c.id) < 0) {
        unlocked.push(c.id);
        saveUnlockedChars(unlocked);
        if (Audio) Audio.unlock();
      }
      $("modal-password").classList.remove("show");
      openCharacters(); // 刷新图鉴
    } else {
      // 错误
      if (Audio) Audio.pwWrong();
      var attempts = getAttempts();
      attempts.used++;
      saveAttempts(attempts);
      if (attempts.used >= 3) {
        $("password-attempts").textContent = "密码错误，今日次数已用完，已锁定";
        $("password-slots").style.display = "none";
        $("password-keys").style.display = "none";
        $("btn-pw-confirm").style.display = "none";
        $("password-hint").textContent = "明日再来尝试吧。";
      } else {
        $("password-attempts").textContent = "密码错误，剩余尝试次数：" + (3 - attempts.used);
        clearPwSlots();
      }
    }
  }

  /* ============================================================
     事件绑定
     ============================================================ */
  function bindEvents() {
    $("btn-start-game").addEventListener("click", startNewGame);
    $("btn-gallery").addEventListener("click", openGallery);
    $("btn-characters").addEventListener("click", openCharacters);

    $("btn-intro-next").addEventListener("click", function () { enterDay(1); });

    $("btn-gallery-back").addEventListener("click", function () { showView("view-start"); });
    $("btn-characters-back").addEventListener("click", function () { showView("view-start"); });
    $("btn-detail-back").addEventListener("click", function () { showView("view-characters"); });

    // 人物图鉴详情 tabs
    var detailTabs = document.querySelectorAll(".detail-tab");
    for (var i = 0; i < detailTabs.length; i++) {
      detailTabs[i].addEventListener("click", function () {
        switchDetailPage(parseInt(this.getAttribute("data-page")));
      });
    }

    // 密码输入
    $("btn-pw-confirm").addEventListener("click", confirmPassword);
    $("btn-pw-cancel").addEventListener("click", function () {
      if (Audio) Audio.click();
      $("modal-password").classList.remove("show");
      pwTargetId = null;
    });

    // 密码槽：直接键盘输入支持
    var slots = document.querySelectorAll(".pw-slot");
    for (var s = 0; s < slots.length; s++) {
      slots[s].addEventListener("input", function () {
        var val = this.value;
        if (val.length > 1) this.value = val.charAt(val.length - 1);
        // 自动跳到下一个
        var idx = parseInt(this.getAttribute("data-idx"));
        if (this.value && idx < 2) {
          document.querySelector('.pw-slot[data-idx="' + (idx + 1) + '"]').focus();
        }
      });
    }

    $("tool-computer").addEventListener("click", openComputer);
    $("tool-scanner").addEventListener("click", openItems);
    $("tool-register").addEventListener("click", openRegister);
    $("tool-magnifier").addEventListener("click", toggleMagnifier);

    $("btn-allow").addEventListener("click", function () { makeDecision(true); });
    $("btn-deny").addEventListener("click", function () { makeDecision(false); });

    var closeBtns = document.querySelectorAll("[data-close]");
    for (var i = 0; i < closeBtns.length; i++) {
      closeBtns[i].addEventListener("click", function () {
        var id = this.getAttribute("data-close");
        $(id).classList.remove("show");
      });
    }

    $("btn-ending-close").addEventListener("click", function () {
      $("modal-ending").classList.remove("show");
      showView("view-start");
    });

    // 放大镜跟随
    var scene = $("view-game");
    function moveLens(clientX, clientY) {
      if (!state.magnifierActive) return;
      var lens = $("magnifier-lens");
      var appRect = document.getElementById("app").getBoundingClientRect();
      var x = clientX - appRect.left;
      var y = clientY - appRect.top;
      lens.style.left = (x - 75) + "px";
      lens.style.top = (y - 75) + "px";
      applyMagnifierLocal(clientX, clientY);
    }

    function applyMagnifierLocal(clientX, clientY) {
      var c = state.current;
      if (!c || !hasDualImg(c)) return;
      var mag = $("customer-img-mag");
      var wrap = $("customer-wrap");
      var wrapRect = wrap.getBoundingClientRect();
      var px = (clientX - wrapRect.left) / wrapRect.width * 100;
      var py = (clientY - wrapRect.top) / wrapRect.height * 100;
      if (px < 0 || px > 100 || py < 0 || py > 100) {
        mag.style.opacity = "0";
        return;
      }
      var radiusPct = 20;
      mag.style.opacity = "1";
      mag.style.clipPath = "circle(" + radiusPct + "% at " + px + "% " + py + "%)";
    }

    scene.addEventListener("mousemove", function (e) { moveLens(e.clientX, e.clientY); });
    scene.addEventListener("touchmove", function (e) {
      if (e.touches.length > 0) moveLens(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
  }

  function init() {
    // 一次性清除旧存档（含之前「图鉴全开」作弊留下的解锁记录），仅执行一次
    try {
      if (!localStorage.getItem("qiri_save_cleared_v1")) {
        localStorage.clear();
        localStorage.setItem("qiri_save_cleared_v1", "1");
      }
    } catch (e) {}

    bindEvents();
    showView("view-start");

    // 首次点击任意处启动音频（浏览器自动播放策略）
    var unlockAudio = function () {
      if (Audio) Audio.startBGM();
      document.removeEventListener("click", unlockAudio);
      document.removeEventListener("touchstart", unlockAudio);
    };
    document.addEventListener("click", unlockAudio);
    document.addEventListener("touchstart", unlockAudio);

    // 显示惊悚预警页：3 秒后自动关闭，点击任意处也可关闭
    showWarning();
  }

  /* ---------- 惊悚预警页 ---------- */
  function showWarning() {
    var overlay = $("warning-overlay");
    if (!overlay) { return; }
    overlay.classList.add("show");

    var closed = false;
    function closeWarning() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      overlay.classList.remove("show");
      // 预警页的点击已通过全局 unlockAudio 触发了 BGM，这里无需重复处理
    }

    // 3 秒后自动关闭
    var timer = setTimeout(closeWarning, 3000);

    // 点击 / 触摸任意位置关闭（延迟绑定，避免与其它首次点击冲突）
    var handler = function () { closeWarning(); };
    setTimeout(function () {
      if (closed) return;
      overlay.addEventListener("click", handler);
      overlay.addEventListener("touchstart", handler);
    }, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

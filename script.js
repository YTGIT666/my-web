"use strict";

/**
 * 首页交互脚本。
 *
 * 页面结构一览（与 index.html 中的 id 对应）：
 *   - 主界面：标题、提示文字、“点我”与“重置”按钮
 *   - 左上角齿轮  -> 打开“空壳面板”（看起来什么也没有）
 *   - 空壳面板里的「也」字 -> 连点 3 次才会打开真正的设置面板（隐藏入口）
 *   - 暗语输入弹窗：点满 N 次后出现，输对暗语弹出图片
 *   - 错误弹窗：暗语错误时提示并重置进度
 *   - 设置面板：修改标题、文案、暗语、触发次数、弹窗图片
 *
 * 依赖 config.js 暴露的 window.SiteConfig 完成配置的读取与保存。
 */

/* ======================= 常量 ======================= */

/** 设置面板中允许上传的图片大小上限（1.5MB，避免撑爆 localStorage） */
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;

/** 连点「也」字达到该次数才会打开真正的后台 */
const YE_CLICKS_REQUIRED = 3;

/** 两次点击「也」字间隔超过该毫秒数则计数清零，要求连续点击 */
const YE_CLICK_GAP_MS = 1500;

/** 连点“重置”达到该次数时弹出整蛊提示 */
const RESET_CLICKS_REQUIRED = 5;

/** 两次点击“重置”间隔超过该毫秒数则计数清零，要求连续点击 */
const RESET_CLICK_GAP_MS = 1200;

/** 连点“重置”达到该次数时，放行进入暗语正确的界面 */
const RESET_REVEAL_AT = 10;

/** 被放行时显示在首页提示行的文字 */
const AUTO_REVEAL_MESSAGE = "真拿你没办法";

/** 可在弹窗内聚焦的元素选择器（用于自动聚焦与焦点陷阱） */
const FOCUSABLE_SELECTOR = "input:not([type=file]), textarea, button, select, a[href], [tabindex]:not([tabindex='-1'])";

/* ======================= 元素引用 ======================= */

/** 简写：按 id 取元素 */
const $ = (id) => document.getElementById(id);

// 主界面
const siteTitle = $("site-title");
const msg = $("msg");
const btn = $("btn");
const resetBtn = $("reset-btn");

// 暗语输入弹窗
const promptModal = $("prompt-modal");
const promptForm = $("prompt-form");
const promptTitle = $("prompt-title");
const promptHint = $("prompt-hint");
const promptInput = $("prompt-input");
const promptCancel = $("prompt-cancel");
const promptError = $("prompt-error");

// 图片弹窗
const imageModal = $("image-modal");
const imageClose = $("image-close");
const image = $("image");
const imageCaption = $("image-caption");

// 错误弹窗
const errorModal = $("error-modal");
const errorClose = $("error-close");
const errorOk = $("error-ok");

// 连点重置键的整蛊提示
const resetTipModal = $("reset-tip-modal");
const resetTipClose = $("reset-tip-close");
const resetTipOk = $("reset-tip-ok");

// 连点重置 10 次的放行提示（独立弹窗）
const relentModal = $("relent-modal");
const relentClose = $("relent-close");
const relentOk = $("relent-ok");

// 空壳面板与隐藏入口
const settingsBtn = $("settings-btn");
const blankModal = $("blank-modal");
const blankClose = $("blank-close");
const yeTrigger = $("ye-trigger");

// 设置面板
const settingsModal = $("settings-modal");
const settingsForm = $("settings-form");
const settingsClose = $("settings-close");
const settingsSave = $("settings-save");
const settingsDefault = $("settings-default");
const settingsStatus = $("settings-status");
const settingsImageInput = settingsForm.elements.image;
const popupAtInput = settingsForm.elements.popupAt;
const imageFile = $("f-imageFile");
const imagePreview = $("image-preview");

/* ======================= 运行时状态 ======================= */

/** 当前配置（由 SiteConfig 读取，可在设置面板中热更新） */
const CONFIG = SiteConfig.load();

let count = 0; // 本次会话中点击“点我”的次数
let prompted = false; // 本轮是否已弹出过暗语框，避免重复弹出
let lastFocus = null; // 打开弹窗前聚焦的元素，关闭时还原，保证键盘操作连贯
let pendingImage = null; // 设置面板中已选但尚未保存的图片（DataURL）
let yeClicks = 0; // 「也」字连续点击计数
let yeResetTimer = 0; // 计数清零计时器句柄
let resetClicks = 0; // “重置”键连续点击计数
let resetTimer = 0; // 重置键计数清零计时器句柄

/* ======================= 配置渲染 ======================= */

/**
 * 把配置渲染到页面文字与图片上。
 * 设置面板保存、恢复默认、其他标签页修改时都会调用。
 *
 * @param {typeof SiteConfig.DEFAULTS} config 最新配置
 */
function applyConfig(config) {
  Object.assign(CONFIG, config);

  document.title = CONFIG.title;
  siteTitle.textContent = CONFIG.title;
  msg.textContent = CONFIG.message;

  promptHint.textContent = CONFIG.promptHint;
  promptTitle.textContent = SiteConfig.format(CONFIG.promptTitle, { count: CONFIG.popupAt });

  image.src = CONFIG.image;
  image.alt = CONFIG.imageCaption;
  imageCaption.textContent = CONFIG.imageCaption;
}

/** 更新首页提示文字（点击计数、暗语结果等都走这里） */
function setMessage(text) {
  msg.textContent = text;
}

/* ======================= 弹窗通用逻辑 ======================= */

/** 所有弹窗，便于统一判断“是否还有弹窗开着” */
const modals = [promptModal, imageModal, errorModal, resetTipModal, relentModal, blankModal, settingsModal];

/**
 * 打开弹窗：显示、锁定页面滚动、把焦点移入弹窗。
 * @param {HTMLElement} modal
 */
function openModal(modal) {
  if (!modal.hidden) return;

  lastFocus = document.activeElement;
  modal.hidden = false;
  document.body.classList.add("modal-open");

  const focusTarget = modal.querySelector(FOCUSABLE_SELECTOR);
  if (focusTarget) focusTarget.focus();
}

/**
 * 关闭弹窗：隐藏、在所有弹窗都关闭时恢复页面滚动、把焦点还给触发元素。
 * @param {HTMLElement} modal
 */
function closeModal(modal) {
  if (modal.hidden) return;

  modal.hidden = true;
  if (modals.every((m) => m.hidden)) {
    document.body.classList.remove("modal-open");
  }

  // 只有原触发元素仍在文档中时才还原焦点，避免聚焦到已移除的节点
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  lastFocus = null;
}

/** 返回当前最上层的可见弹窗，没有则返回 null */
function topModal() {
  return modals.find((m) => !m.hidden) ?? null;
}

/**
 * 焦点陷阱：让 Tab / Shift+Tab 在弹窗内部循环，不跑到背后的页面上。
 * @param {KeyboardEvent} e
 * @param {HTMLElement} modal
 */
function trapFocus(e, modal) {
  const focusable = [...modal.querySelectorAll(FOCUSABLE_SELECTOR)].filter((el) => !el.disabled);
  if (focusable.length === 0) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * 统一的弹窗关闭入口：暗语框需要额外处理“取消”文案，其余直接关闭。
 * @param {HTMLElement} modal
 */
function dismissModal(modal) {
  if (modal === promptModal) {
    cancelPrompt();
  } else {
    closeModal(modal);
  }
}

// 点击遮罩关闭它所在的弹窗
document.querySelectorAll(".modal-backdrop[data-close]").forEach((backdrop) => {
  backdrop.addEventListener("click", () => {
    const modal = backdrop.closest(".modal");
    if (modal) dismissModal(modal);
  });
});

// 键盘：Esc 关闭最上层弹窗，Tab 在弹窗内循环
document.addEventListener("keydown", (e) => {
  const modal = topModal();
  if (!modal) return;

  if (e.key === "Escape") {
    e.preventDefault();
    dismissModal(modal);
    return;
  }

  if (e.key === "Tab") trapFocus(e, modal);
});

/* ======================= 点击计数与暗语流程 ======================= */

/**
 * 点击“点我”：累计次数，达到阈值时弹出暗语输入框（每轮只弹一次）。
 */
function handleClick() {
  count += 1;
  setMessage(`你点了 ${count} 次`);

  if (count === CONFIG.popupAt && !prompted) {
    prompted = true;
    openPrompt();
  }
}

/** 打开暗语输入框，清空上次的输入与错误提示 */
function openPrompt() {
  promptError.hidden = true;
  promptError.textContent = "";
  promptInput.value = "";
  promptTitle.textContent = SiteConfig.format(CONFIG.promptTitle, { count });
  openModal(promptModal);
}

/** 取消输入：关闭弹窗并提示已取消 */
function cancelPrompt() {
  if (promptModal.hidden) return;
  closeModal(promptModal);
  setMessage(CONFIG.cancelMessage);
}

/** 在弹窗内就地显示校验错误（如暗语为空） */
function showPromptError(text) {
  promptError.textContent = text;
  promptError.hidden = false;
  promptInput.focus();
}

/**
 * 提交暗语：
 *   - 为空：就地提示，不关闭弹窗
 *   - 正确：关闭输入框，弹出图片
 *   - 错误：重置进度，弹出错误提示弹窗
 */
function submitPrompt() {
  const value = promptInput.value.trim();

  if (value === "") {
    showPromptError(CONFIG.emptyError);
    return;
  }

  closeModal(promptModal);

  if (value === CONFIG.secretCode) {
    setMessage(SiteConfig.format(CONFIG.successMessage, { count }));
    openModal(imageModal);
    return;
  }

  reset();
  setMessage(SiteConfig.format(CONFIG.errorMessage, { code: value }));
  openModal(errorModal);
}

/**
 * 重置进度：次数归零、允许再次弹出暗语框、关闭输入框与图片弹窗。
 * 注意：不关闭设置面板与错误弹窗，避免用户正在操作时被打断。
 */
function reset() {
  count = 0;
  prompted = false;
  [promptModal, imageModal].forEach(closeModal);
  setMessage(CONFIG.message);
}

/**
 * 点击“重置”键：重置一次，并累计连点次数。
 * 连点 5 次 -> 弹整蛊提示“会坏掉的”；继续点到 10 次 -> 提示“真拿你没办法”
 * 并直接展示暗语正确后的界面。
 * 两次点击间隔超过 RESET_CLICK_GAP_MS 会清零，避免平常使用误触。
 */
function handleResetClick() {
  reset();

  resetClicks += 1;

  window.clearTimeout(resetTimer);
  resetTimer = window.setTimeout(() => {
    resetClicks = 0;
  }, RESET_CLICK_GAP_MS);

  // 第 10 次：放行，直接展示暗语正确的界面
  if (resetClicks >= RESET_REVEAL_AT) {
    revealByReset();
    return;
  }

  // 第 5 次：整蛊提示
  if (resetClicks === RESET_CLICKS_REQUIRED) {
    openModal(resetTipModal);
  }
}

/**
 * 连点“重置”满 RESET_REVEAL_AT 次时放行：
 * 关闭“会坏掉的”提示，改为弹出独立的“真拿你没办法”弹窗。
 * 计数一并清零，重新开始新一轮。
 * 图片来源：用户点弹窗里的“好吧”或关闭后再决定（见 relentOk 的绑定）。
 */
function revealByReset() {
  resetClicks = 0;
  window.clearTimeout(resetTimer);

  closeModal(resetTipModal);
  openModal(relentModal);
}

/**
 * 关闭“真拿你没办法”弹窗后，展示暗语正确后的界面：
 * 首页提示行改为放行文案，并弹出图片。
 */
function showRevealed() {
  setMessage(AUTO_REVEAL_MESSAGE);
  openModal(imageModal);
}

/* ======================= 空壳面板与隐藏入口 ======================= */

/**
 * 打开空壳面板（设置键的公开行为）。
 * 面板内部几乎为空，真正的后台入口是里面的「也」字。
 */
function openBlankPanel() {
  yeClicks = 0;
  window.clearTimeout(yeResetTimer);
  openModal(blankModal);
}

/**
 * 「也」字点击计数：连续点击达到 YE_CLICKS_REQUIRED 次后进入真正的设置面板。
 * 两次点击间隔超过 YE_CLICK_GAP_MS 会清零，防止误触累积。
 */
function handleYeClick() {
  yeClicks += 1;

  window.clearTimeout(yeResetTimer);
  yeResetTimer = window.setTimeout(() => {
    yeClicks = 0;
  }, YE_CLICK_GAP_MS);

  if (yeClicks >= YE_CLICKS_REQUIRED) {
    yeClicks = 0;
    window.clearTimeout(yeResetTimer);
    closeModal(blankModal);
    openSettings();
  }
}

/* ======================= 设置面板 ======================= */

/**
 * 用配置填充设置表单。
 * @param {typeof SiteConfig.DEFAULTS} config
 */
function fillSettingsForm(config) {
  SiteConfig.FIELDS.forEach((key) => {
    const field = settingsForm.elements[key];
    if (field) field.value = config[key];
  });

  pendingImage = null;
  imageFile.value = "";
  updatePreview();
}

/**
 * 从表单读取配置。
 * 若用户已选择新图片，则优先使用图片的 DataURL，直接覆盖图片地址输入框的内容。
 * @returns {Partial<typeof SiteConfig.DEFAULTS>}
 */
function readSettingsForm() {
  /** @type {Record<string, string>} */
  const data = {};

  SiteConfig.FIELDS.forEach((key) => {
    const field = settingsForm.elements[key];
    if (field) data[key] = field.value;
  });

  if (pendingImage) data.image = pendingImage;
  return data;
}

/** 打开设置面板：清空状态提示并回填当前配置 */
function openSettings() {
  setSettingsStatus("");
  fillSettingsForm(CONFIG);
  openModal(settingsModal);
}

/**
 * 在设置面板底部显示一行状态文字。
 * @param {string} text
 * @param {"info"|"success"|"error"} [type]
 */
function setSettingsStatus(text, type = "info") {
  settingsStatus.textContent = text;
  settingsStatus.className = text ? `status ${type}` : "status";
}

/** 根据“待保存图片 / 地址输入框”更新图片预览 */
function updatePreview() {
  const src = pendingImage || settingsImageInput.value.trim();

  if (src) {
    imagePreview.src = src;
    imagePreview.hidden = false;
  } else {
    imagePreview.removeAttribute("src");
    imagePreview.hidden = true;
  }
}

/**
 * 读取用户选择的图片文件并转为 DataURL，超出限制时给出提示。
 * @param {File} file
 */
function handleImageFile(file) {
  if (!file.type.startsWith("image/")) {
    setSettingsStatus("请选择图片文件。", "error");
    imageFile.value = "";
    return;
  }

  if (file.size > MAX_IMAGE_BYTES) {
    const mb = (file.size / 1024 / 1024).toFixed(2);
    setSettingsStatus(`图片过大（${mb} MB），请压缩到 1.5MB 以内。`, "error");
    imageFile.value = "";
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    pendingImage = String(reader.result);
    settingsImageInput.value = file.name;
    updatePreview();
    setSettingsStatus("图片已载入，点击“保存”后生效。");
  };

  reader.onerror = () => setSettingsStatus("图片读取失败，请重试。", "error");

  reader.readAsDataURL(file);
}

/* ======================= 事件绑定 ======================= */

// 主界面按钮
btn.addEventListener("click", handleClick);
resetBtn.addEventListener("click", handleResetClick);

// 暗语输入弹窗
promptForm.addEventListener("submit", (e) => {
  e.preventDefault(); // 阻止表单刷新页面
  submitPrompt();
});
promptCancel.addEventListener("click", cancelPrompt);

// 图片弹窗、错误弹窗、整蛊提示
imageClose.addEventListener("click", () => closeModal(imageModal));
errorClose.addEventListener("click", () => closeModal(errorModal));
errorOk.addEventListener("click", () => closeModal(errorModal));
resetTipClose.addEventListener("click", () => closeModal(resetTipModal));
resetTipOk.addEventListener("click", () => closeModal(resetTipModal));

// “真拿你没办法”弹窗：点“好吧”或 × 关闭后，展示暗语正确的界面
relentClose.addEventListener("click", () => {
  closeModal(relentModal);
  showRevealed();
});
relentOk.addEventListener("click", () => {
  closeModal(relentModal);
  showRevealed();
});

// 齿轮 -> 空壳面板
settingsBtn.addEventListener("click", openBlankPanel);
blankClose.addEventListener("click", () => closeModal(blankModal));

// 「也」字：点击 3 次进入后台，同时支持键盘 Enter / 空格
yeTrigger.addEventListener("click", handleYeClick);
yeTrigger.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    handleYeClick();
  }
});

// 设置面板
settingsClose.addEventListener("click", () => closeModal(settingsModal));

settingsForm.addEventListener("input", (e) => {
  if (e.target === settingsImageInput) updatePreview();

  // 触发次数必须是正整数，否则阻止表单提交
  if (e.target === popupAtInput) {
    const n = Number.parseInt(popupAtInput.value, 10);
    popupAtInput.setCustomValidity(Number.isFinite(n) && n > 0 ? "" : "请输入大于 0 的整数");
  }
});

imageFile.addEventListener("change", () => {
  const file = imageFile.files && imageFile.files[0];
  if (file) handleImageFile(file);
});

settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();

  if (!settingsForm.checkValidity()) {
    settingsForm.reportValidity();
    setSettingsStatus("有必填项未正确填写，请检查后再保存。", "error");
    return;
  }

  try {
    settingsSave.disabled = true;

    const saved = SiteConfig.save(readSettingsForm());
    applyConfig(saved);
    reset();
    fillSettingsForm(saved);
    setSettingsStatus("已保存并生效。", "success");
  } catch (err) {
    setSettingsStatus(err.message, "error");
  } finally {
    settingsSave.disabled = false;
  }
});

settingsDefault.addEventListener("click", () => {
  if (!window.confirm("确定恢复为默认内容吗？当前自定义配置会被清除。")) return;

  const defaults = SiteConfig.resetAll();
  applyConfig(defaults);
  reset();
  fillSettingsForm(defaults);
  setSettingsStatus("已恢复默认内容。", "success");
});

// 其他标签页修改配置时，本页自动同步
window.addEventListener("storage", (e) => {
  if (e.key !== SiteConfig.STORAGE_KEY) return;

  applyConfig(SiteConfig.load());
  reset();
});

/* ======================= 初始化 ======================= */

applyConfig(CONFIG);
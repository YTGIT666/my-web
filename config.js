"use strict";

/**
 * 站点配置的存取层（由 index.html 引入，全局挂载 window.SiteConfig）。
 *
 * 职责：
 *   1. 提供默认配置 DEFAULTS
 *   2. 读写浏览器 localStorage，做类型校验与非法值回退
 *   3. 提供 {count} / {code} 之类的文案占位符替换
 *
 * 说明：配置存在浏览器本地，仅对当前浏览器有效；换设备或清除缓存会恢复默认。
 */
(function (global) {
  /** localStorage 的存储键名，带上版本号便于日后结构升级 */
  const STORAGE_KEY = "my-web:site-config:v1";

  /**
   * 全部可配置项及其默认值。
   * 值类型决定校验方式：number 类型会强制解析为正整数，string 类型不允许为空。
   * 新增字段时只要在这里补一行，后台表单与校验会自动覆盖（后台需同步加一个 name 相同的输入框）。
   */
  const DEFAULTS = {
    // —— 页面基础 ——
    title: "Hello World", // 浏览器标签标题 + 页面大标题
    message: "这是一个最小网页模板。", // 首页提示文字（初始与重置后显示）

    // —— 暗语输入弹窗文案 ——
    promptTitle: "你已经点了 {count} 次！", // 弹窗标题，{count} 会被替换成实际点击次数
    promptHint: "请输入暗语：", // 输入框上方的提示
    emptyError: "暗语不能为空。", // 提交空值时的提示
    successMessage: "暗语正确！你点了 {count} 次。", // 暗语正确时的提示
    errorMessage: "进不来吧，杂鱼", // 暗语错误时的提示，会同时显示在错误弹窗里
    cancelMessage: "已取消输入。", // 取消输入时的提示

    // —— 暗语规则 ——
    secretCode: "666", // 正确的暗语内容
    popupAt: 8, // 第几次点击“点我”时弹出暗语输入框

    // —— 弹窗图片 ——
    image: "timetable.jpg", // 图片地址：本地文件名或完整 URL，也可能是上传后的 Base64
    imageCaption: "当前周课表·按班级", // 图片说明文字
  };

  /** 所有配置字段名，供遍历与后台表单对齐时使用 */
  const FIELDS = Object.keys(DEFAULTS);

  /**
   * 把任意来源的数据整理成一份合法配置。
   * 缺失、类型错误、空字符串、非正整数的字段都会回退为默认值，保证页面永远拿到可用数据。
   *
   * @param {unknown} raw 待校验的数据（通常来自 localStorage）
   * @returns {typeof DEFAULTS} 完整的合法配置
   */
  function normalize(raw) {
    const config = { ...DEFAULTS };
    if (!raw || typeof raw !== "object") return config;

    FIELDS.forEach((key) => {
      const value = raw[key];
      const fallback = DEFAULTS[key];

      // 数字型字段：必须是大于 0 的整数
      if (typeof fallback === "number") {
        const n = Number.parseInt(value, 10);
        config[key] = Number.isFinite(n) && n > 0 ? n : fallback;
        return;
      }

      // 字符串型字段：必须是非空字符串（保留原始空格，不做 trim 后再存）
      if (typeof value === "string" && value.trim() !== "") {
        config[key] = value;
      }
    });

    return config;
  }

  /**
   * 读取配置。JSON 损坏或被禁用 localStorage 时安全返回默认值。
   * @returns {typeof DEFAULTS}
   */
  function load() {
    try {
      return normalize(JSON.parse(global.localStorage.getItem(STORAGE_KEY)));
    } catch {
      return { ...DEFAULTS };
    }
  }

  /**
   * 合并并保存配置。未提供的字段沿用当前值。
   * @param {Partial<typeof DEFAULTS>} partial 需要更新的字段
   * @returns {typeof DEFAULTS} 保存后的完整配置
   * @throws {Error} 超出 localStorage 配额时抛出（通常是上传的图片太大）
   */
  function save(partial) {
    const next = normalize({ ...load(), ...partial });

    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      throw new Error("保存失败（可能是图片太大，请换一张更小的图片）");
    }

    return next;
  }

  /**
   * 清除本地配置，回到默认值。
   * @returns {typeof DEFAULTS} 默认配置
   */
  function resetAll() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* 隐私模式等场景可能禁止删除，忽略即可 */
    }
    return { ...DEFAULTS };
  }

  /**
   * 替换文案里的占位符，如 "{count}" / "{code}"。
   * 未提供对应值的占位符会原样保留，便于排查。
   *
   * @param {string} template 配置中的文案模板
   * @param {Record<string, unknown>} vars 占位符对应的实际值
   * @returns {string}
   */
  function format(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, (match, key) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
    );
  }

  global.SiteConfig = { STORAGE_KEY, DEFAULTS, FIELDS, load, save, resetAll, format };
})(window);
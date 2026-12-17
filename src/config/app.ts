const appName = String(import.meta.env.VITE_APP_NAME || "").trim();

if (!appName) {
  throw new Error("缺少 VITE_APP_NAME，请使用对应品牌的 dev/build 命令启动");
}

/** 当前构建对应的品牌名（页面内文案展示统一取此值，禁止源码硬编码）。 */
export const APP_NAME = appName;

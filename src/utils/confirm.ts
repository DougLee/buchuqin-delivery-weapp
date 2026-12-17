export interface ConfirmOptions {
  title: string;
  content: string;
  confirmText?: string;
  cancelText?: string;
  confirmColor?: string;
  showCancel?: boolean;
}

/** Promise 化 uni.showModal 确认弹窗（确认返回 true，取消或失败返回 false） */
export function confirmModal(options: ConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    uni.showModal({
      confirmText: "确认",
      cancelText: "取消",
      ...options,
      success: (r) => resolve(Boolean(r.confirm)),
      fail: () => resolve(false),
    });
  });
}

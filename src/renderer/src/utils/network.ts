const NETWORK_ERROR_RE =
  /连接超时|代理连接失败|代理可能|网络不可用|网络请求失败|连接被中断|连接被拒绝|net::ERR_|ERR_CONNECTION|ERR_PROXY|ERR_TUNNEL|ERR_NAME|请求超时|检查网络或代理/i

/** 判断错误文案是否属于网络 / 代理类问题，用于决定是否展示代理自查提示 */
export function isNetworkError(message: string | null | undefined): boolean {
  return NETWORK_ERROR_RE.test(message ?? '')
}

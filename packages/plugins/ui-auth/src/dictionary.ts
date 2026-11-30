import { authFlowDictionary } from "@orahako/academic-kit"
import { defineDictionary } from "@orahako/sdk"

export const authUiDictionary = defineDictionary({
  zh: {
    pageTitle: "登录",
    ...authFlowDictionary.zh,
    session: {
      expired: "登录已过期，请重新登录",
      relogin: "重新登录",
      reloggingIn: "正在更新数据...",
      logout: "退出登录",
      logoutConfirm: "确定要退出登录吗？",
      cancel: "取消",
      logoutSuccess: "已退出登录",
      signIn: "去登录",
      notSignedIn: "未登录",
      notSignedInDesc: "登录后可查看学籍与教务数据",
      reloginRateLimitInterval: "登录过于频繁，请 {seconds} 秒后再试",
      reloginRateLimitWindow: "15分钟内登录次数已达上限，请 {minutes}:{seconds} 后再试",
    },
    activity: {
      refreshing: "正在刷新数据",
      staleTooltip: "当前显示缓存数据，刷新失败",
    },
    profile: {
      fallbackName: "未登录",
      studentInfo: "学生信息",
    },
  },
  en: {
    pageTitle: "Login",
    ...authFlowDictionary.en,
    session: {
      expired: "Login expired, please sign in again",
      relogin: "Re-login",
      reloggingIn: "Updating data...",
      logout: "Logout",
      logoutConfirm: "Are you sure you want to log out?",
      cancel: "Cancel",
      logoutSuccess: "Logged out",
      signIn: "Sign in",
      notSignedIn: "Not signed in",
      notSignedInDesc: "Sign in to access your student record and academic services",
      reloginRateLimitInterval: "Too many login attempts. Please try again in {seconds}s",
      reloginRateLimitWindow:
        "Login limit reached (3 per 15 min). Please try again in {minutes}:{seconds}",
    },
    activity: {
      refreshing: "Refreshing",
      staleTooltip: "Showing cached data, refresh failed",
    },
    profile: {
      fallbackName: "Not signed in",
      studentInfo: "Student Info",
    },
  },
})

export type AuthUiDictionary = typeof authUiDictionary

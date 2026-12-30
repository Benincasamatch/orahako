import { describe, expect, it } from "vitest"
import { classifyYsuRequest, labelYsuRequest } from "../src/activity"

describe("labelYsuRequest & classifyYsuRequest", () => {
  it.each([
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/studentWdksapApp/WdksapController/cxxsksap.do",
      "networkActivity.ysu.exams",
    ],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/wdkb/modules/xskcb/cxxszhxqkb.do",
      "networkActivity.ysu.schedule",
    ],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/syxkjg/modules/wdkb/cxxskb.do",
      "networkActivity.ysu.labSchedule",
    ],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/pjapp/api/wdpj/getPjlx.do",
      "networkActivity.ysu.evaluation",
    ],
    ["https://jwxt.ysu.edu.cn/jwapp/sys/cjcx/modules/cjcx/xscjcx.do", "networkActivity.ysu.grades"],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/cjcx/modules/cjcx/cxzxfaxfjd.do",
      "networkActivity.ysu.gpa",
    ],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/cjcx/modules/cjcx/jxbcjtjcx.do",
      "networkActivity.ysu.gradeStats",
    ],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/xsjbxxgl/modules/xsjbxx/cxxsjbxxlb.do",
      "networkActivity.ysu.studentInfo",
    ],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/xsfacx/modules/pyfacxepg/grpyfacx.do",
      "networkActivity.ysu.trainingPlan",
    ],
    [
      "https://jwxt.ysu.edu.cn/jwapp/sys/bkbl/modules/bkbm/cxxtcs.do",
      "networkActivity.ysu.makeupExams",
    ],
    ["https://cer.ysu.edu.cn/authserver/login", "networkActivity.ysu.cas"],
    ["https://cer.ysu.edu.cn/authserver/reAuthCheck/reAuthSubmit.do", "networkActivity.ysu.casMfa"],
    ["https://jwxt.ysu.edu.cn/jwglxt/xtgl/login_slogin.html", "networkActivity.ysu.jwxtLogin"],
    ["https://jwxt.ysu.edu.cn/jwapp/sys/emaphome/portal/index.do", "networkActivity.ysu.portal"],
    ["https://jwxt.ysu.edu.cn/jwapp/code/c1e19f4d.do", "networkActivity.ysu.codes"],
    [
      "https://jwxt.ysu.edu.cn/jwmobile/biz/v410/lesson/queryCurrentLesson",
      "networkActivity.ysu.mobileLesson",
    ],
    ["https://jwxt.ysu.edu.cn/jwmobile/biz/v410/signin/sign", "networkActivity.ysu.signin"],
    ["https://example.com/jwapp/sys/cjcx/modules/cjcx/xscjcx.do", undefined],
    ["https://jwxt.ysu.edu.cn/jwapp/sys/unknown/module.do", undefined],
  ])("labels %s", (url, label) => {
    expect(labelYsuRequest(url)).toBe(label)
  })

  it.each([
    ["https://open.weixin.qq.com/connect/qrconnect", "wechat"],
    ["https://cer.ysu.edu.cn/authserver/login", "auth"],
    ["https://cer.ysu.edu.cn/personalInfo/personCenter/index.html", "auth"],
    ["https://jwxt.ysu.edu.cn/jwmobile/auth/index", "mobile"],
    ["https://jwxt.ysu.edu.cn/jwapp/sys/cjcx/modules/cjcx/xscjcx.do", "academic"],
    ["https://example.com/authserver/login", undefined],
  ])("classifies %s into coarse category %s", (url, category) => {
    expect(classifyYsuRequest(url)).toBe(category)
  })

  it("matches custom endpoint hosts when explicitly supplied", () => {
    const customHosts = new Set(["jwxt-mirror.example.org"])
    expect(
      labelYsuRequest(
        "https://jwxt-mirror.example.org/jwapp/sys/cjcx/modules/cjcx/xscjcx.do",
        customHosts
      )
    ).toBe("networkActivity.ysu.grades")
    expect(
      classifyYsuRequest(
        "https://jwxt-mirror.example.org/jwapp/sys/cjcx/modules/cjcx/xscjcx.do",
        customHosts
      )
    ).toBe("academic")
  })
})

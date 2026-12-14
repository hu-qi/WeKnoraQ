import webview from '@ohos.web.webview';

/**
 * 主页面：用 Web 组件加载打包进 rawfile 的前端产物。
 *
 * 前端用 hash 路由 + 相对路径（`base: './'`），因此可以直接从 rawfile 加载，
 * 不需要本地 HTTP 服务；接口请求走 Web 组件的网络栈。
 */
@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();

  build() {
    Column() {
      Web({ src: $rawfile('index.html'), controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(true)
        .imageAccess(true)
        .mixedMode(MixedMode.All)
        .zoomAccess(false)
        .width('100%')
        .height('100%')
        .onErrorReceive((event) => {
          console.error(`WeKnoraQ web error: ${event.error.getErrorInfo()}`);
        })
    }
    .width('100%')
    .height('100%')
  }
}

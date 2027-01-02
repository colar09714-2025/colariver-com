
    window.commonConfig = viewerModel.commonConfig
    
    window.clientSdk = new Proxy({}, {
      get: (target, prop) => function callClientSdk(...args) {
        
        const caller = {}
        if (Error.captureStackTrace) { Error.captureStackTrace(caller, callClientSdk) }
        return window.externalsRegistry.clientSdk.loaded.then(() => window.__clientSdk__[prop](...args, caller.stack))
      }
    })
    
  
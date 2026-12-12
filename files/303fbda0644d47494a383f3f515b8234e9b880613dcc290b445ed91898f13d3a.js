(() => {
  // src/shared/suppliers/utils_monkeyPatchFetch.ts
  var proxyFetch = function(callback) {
    const originalFetch = fetch;
    window.fetch = async (...args) => {
      let [resource, config] = args;
      const response = await originalFetch(resource, config);
      callback(response);
      return response;
    };
  };

  // src/shared/suppliers/countxhr_worldmain.ts
  var i = 0;
  proxyFetch(async (response) => {
    console.log(++i, response.url);
  });
})();

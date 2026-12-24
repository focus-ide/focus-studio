// The one address of the site that is not a file: a problem report from Focus goes on to its receiver. (Not a redirect: the
// Node of Focus's main process loses the report on the way of one.) Everything else is a file of public/, or its 404 page.
export default {
  async fetch(request, env) {
    if (request.method === "POST" && new URL(request.url).pathname === "/report")
      return fetch("https://report.focusstudio.dev/report", request);
    return env.ASSETS.fetch(request);
  },
};

import { handler, publicState } from "../lib/core.js";
// Shared for 3 seconds, so a full venue refreshing costs only one database read.
export default handler("GET", (_b, _req, res) => {
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=3");
  return publicState();
});

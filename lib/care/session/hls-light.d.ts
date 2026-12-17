// hls.js ships its "light" build (no subtitles, EME or alt-audio: about a third smaller) without
// its own types; it has the same API as the full build.
declare module "hls.js/light" {
  import Hls from "hls.js";
  export default Hls;
}

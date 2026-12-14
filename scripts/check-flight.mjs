import { checkModelStream } from "./check-model-stream.mjs";
import { renderBrowser } from "./render-browser.mjs";

await renderBrowser(async ({page}) => {
  await checkModelStream(page);
});

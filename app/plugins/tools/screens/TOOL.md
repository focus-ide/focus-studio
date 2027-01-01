# Inspect page layouts

Give `screens` a trusted HTML file with local assets. File inspection blocks network requests.
For a running site, omit the file and give `{"url":"http://127.0.0.1:4173/"}` in settings.
For module scripts, prefer a served build (e.g. Vite preview). Start the server before inspecting.
Use its exact hostname. A numeric address and a name for the same machine count as different hosts.
The page can use its HTTP(S) origin and matching WebSocket (ws for http, wss for https) on that port.
Keep scripts, fonts and other resources there. Omit credentials.
Use a URL without private tokens. The settings and browser errors can appear in the report.
Older hosts that block the selected server report the page as unchecked.
Styles or scripts from any other server stay away. Then the page is not judged by its looks: the answer says "not everything was loaded" and names the servers.
Put copies of them beside the page, or name in `unneeded` the servers it is the same without.
Missing typefaces are only told: lines may be of another width. Counters that load `async` do not matter.
Scripts run in a fresh hidden browser for each view. Inspect only sites you trust.
Dialogs, downloads and requests for permissions are refused, so nothing of the page reaches the screen or the disk of the user.
Supply `sizes` as [width, height] pairs in CSS pixels. A small viewport does not emulate touch.
The tool crosses all sizes with `themes` and `languages`, up to 24 combinations.
With default settings it captures three sizes in light and dark mode.
The page must respond to the browser language and preferred colour scheme itself.

Use `{"preset":"quick"}` for one narrow view.
Use `{"preset":"long","languages":["en","fr"]}` to stretch labels by one third.
Growth repeats the ends of text nodes in the temporary copy. It does not translate them.
Try `wait` for a page that draws asynchronously. The tool does not click, type or sign in.
Exclude deliberate overlays with `ignore`, e.g. `[".badge","#demo"]`.
This skips matching subtrees in element checks. Page width and logs remain global.

Start with `sheet.png`. Open the numbered PNG for the full marked view.
Each recurring issue shows the element label, affected view count and worst measurement.
One fault of one element is one finding for all views. Text cut at the side and below, or weak colours that differ between themes, are two.
Open `report.json` for every view's selector, label, measurements, screen and mark number.
Individual images include scrollable content when it fits the capture limits.
Check overlapping text, controls and images visually. Decorative overlays may be intentional.
Ellipses are allowed. The truncate check flags controls and labels with little space left.
It compares client width with scroll width. Explicit line clamps and internal scroll areas are allowed.
Contrast samples the stack under each line at up to three points. Off screen it uses ancestor colours.
Elements that ignore pointer events may be missing from the stack.
Complex backgrounds and effects can prevent measurement. Review those by eye.
The default ratios follow [W3C guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
The size check counts associated labels for checkboxes and radio buttons. Other exceptions may apply.
The canvas check measures nontransparent coverage on readable 2D surfaces.
An opaque blank fill can pass. WebGL and inaccessible canvases require manual inspection.
External requests are grouped by origin. Late requests can fall outside the capture interval.
Checks cover the initial document. Frames, shadow trees and generated content need separate review.

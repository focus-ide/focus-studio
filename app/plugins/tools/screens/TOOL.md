# Inspect page layouts

Give `screens` one local HTML file with its assets available beside it.
Use a trusted static export. Its scripts run in a fresh hidden browser for each view.
The inspected page is cut off from the network before it loads, its workers and sockets too. Keep dependencies local.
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
The report gives CSS selectors, measurements and the corresponding frame numbers.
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

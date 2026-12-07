# Design

The approved source is [docs/design-reference.png](docs/design-reference.png). It was supplied beside the project folder as **DataClean AI Glass-Step Dashboard.png** and copied byte-for-byte into the documented location.

## Reference implementation

- The header uses the stacked-layer mark, DataClean AI wordmark, subtitle, and an in-browser privacy indicator. The hero follows the original two-line hierarchy with a blue-to-pink gradient and an orange underline.
- The four workflow controls retain orange Import, cyan Diagnose, lavender Repair, and peach Export. Each opens its corresponding action or section. Glass rims, layered backgrounds, and shadows indicate the active step. Completion and busy states use icons and accessible labels.
- The desktop grid places the recipe at left, dataset and preview in the center, and data health at right. The bottom bar keeps original-to-result comparisons, Undo, Preview Changes, and Export together.
- The table uses a blue selected view, striped blanks, warm formatting highlights, distinct duplicate row indicators, and blue marks for modified cells. Changed cells retain the previous text through accessible descriptions. Removed records remain reviewable in their own view.
- The health card uses the stacked glass ornament, gradient score, issue counts, horizontal meter, and a paired bar chart. Chart bars share a zero baseline and scale to the largest displayed count. Counts and view states are available as focusable accessible labels and pointer tooltips.

Visual decisions added for the working app include a privacy badge in the header, a Columns view in the preview, and an explicit Apply Changes control after a projection. The synthetic dataset establishes real initial counts. The design reference contains illustrative figures and decorative account controls.

## Responsive and accessibility behavior

The tablet grid moves Data Health below the recipe and preview. On narrow screens the workflow remains above the dataset and panels stack. The data table scrolls inside its panel. The results summary and all bottom actions reflow without page-level horizontal overflow.

Keyboard users can reach the workflow, recipe editor, table viewport, score explanation, and downloads. Native dialogs restore focus to their triggering control. Active views, missing values, removals, and changes are identified in text as well as by color. Reduced-motion preferences suppress transitions and loading animation. The automated browser checks cover keyboard dialog dismissal, focus return, and seven viewport sizes. A formal WCAG 2.2 AA audit is outside the recorded verification.

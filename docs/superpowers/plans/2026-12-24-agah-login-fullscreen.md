# Agah login viewport fix

Date: 2026-12-24

## Defect
The embedded Agah WebView used a fixed 480px height, clipping the lower part of the official login form on some Android devices. The password and CAPTCHA controls could fall below the visible browser area.

## Change
- Use React Native `useWindowDimensions()` to size the browser viewport from the current available window height.
- Replace the fixed 480px viewport with 82% of the current window height, with a 440px minimum.
- The dimension hook recalculates on window-size changes, including Android resize behavior when the keyboard opens.

## Safety and scope
- No changes to Agah authentication, password handling, CAPTCHA, cookies, or domain allowlist.
- No changes to trading, portfolio, or analysis behavior.
- Experimental branch only; do not merge to main or release until CI and on-device login verification pass.

## Device verification
Install the generated APK and confirm username, password, and CAPTCHA are visible; confirm vertical scrolling and keyboard resize do not hide the submit button.

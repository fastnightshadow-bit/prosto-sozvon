# Interface icons

The inline SVG symbols in src/index.html use selected icons from [Lucide Static](https://lucide.dev/guide/static), version **1.89.0**. Only the SVG geometry is copied; the application does not load an icon package or CDN at runtime.

Source: https://registry.npmjs.org/lucide-static/-/lucide-static-1.89.0.tgz

Integrity: sha512-bYYyGCTr49WMpv920sv8hs1YyQquQBi5gnNMfozJXJaSl4N2K7Qa0VYgOYXgar2rqZuIVy3vwB+JY7hXSOXmqw==

The complete ISC/MIT notices are included in [electron/third-party/lucide-LICENSE.txt](../electron/third-party/lucide-LICENSE.txt), which is bundled with the Windows application.

| App symbol | Lucide icon |
| --- | --- |
| i-mic | mic |
| i-micoff | mic-off |
| i-headphones | headphones |
| i-volume | volume-2 |
| i-volumeoff | volume-x |
| i-plus | plus |
| i-user | user-round |
| i-invite | user-round-plus |
| i-link | link |
| i-copy | copy |
| i-phone | phone |
| i-check | check |
| i-signal | signal |
| i-close | x |
| i-shield | shield-check |
| i-info | info |
| i-fullscreen | maximize |
| i-crown | crown |
| i-arrow | arrow-right |
| i-trash | trash |

The wave brand mark, symmetric settings gear, hangup receiver and native window minimize/maximize symbols remain project assets.

Keep symbol IDs stable: app.js switches microphone and speaker symbols when the user toggles controls. Icons inherit rounded strokes and sizing from styles.css. Review normal, muted and small-size variants in the real UI when changing them.

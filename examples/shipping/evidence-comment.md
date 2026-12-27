## Evidence

**Reel** filmed at `9d47e2a`: [390 wide](https://github.com/example-org/tidewell/blob/canon/frames/pr-212/reel-390.webp?raw=true)

**Reel covers:** the first save, the declined prompt, and the second save asking nothing

**Base:** [`3b91f04`](https://github.com/example-org/tidewell/commit/3b91f04c2a6e7d18f5c0a9e4b27d6c13f8e05a92) · **Head:** [`9d47e2a`](https://github.com/example-org/tidewell/commit/9d47e2a1c6f03b85e7a4d2c91f60b38e5a7c4d10)

**station-page / station-save, 390 light**

| Before                                                                                                                                                                                                          | After                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://github.com/example-org/tidewell/blob/3b91f04c2a6e7d18f5c0a9e4b27d6c13f8e05a92/canon/evidence/station-page/station-save-light-390.png?raw=true" width="390" alt="station-save-light-390 base"> | <img src="https://github.com/example-org/tidewell/blob/9d47e2a1c6f03b85e7a4d2c91f60b38e5a7c4d10/canon/evidence/station-page/station-save-light-390.png?raw=true" width="390" alt="station-save-light-390 head"> |

**station-page / station-save, 390 dark**

| Before                                                                                                                                                                                                        | After                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://github.com/example-org/tidewell/blob/3b91f04c2a6e7d18f5c0a9e4b27d6c13f8e05a92/canon/evidence/station-page/station-save-dark-390.png?raw=true" width="390" alt="station-save-dark-390 base"> | <img src="https://github.com/example-org/tidewell/blob/9d47e2a1c6f03b85e7a4d2c91f60b38e5a7c4d10/canon/evidence/station-page/station-save-dark-390.png?raw=true" width="390" alt="station-save-dark-390 head"> |

<details>
<summary>More pictures (2)</summary>

**station-page / station-save, 1440 light**

| Before                                                                                                                                                                                                            | After                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://github.com/example-org/tidewell/blob/3b91f04c2a6e7d18f5c0a9e4b27d6c13f8e05a92/canon/evidence/station-page/station-save-light-1440.png?raw=true" width="400" alt="station-save-light-1440 base"> | <img src="https://github.com/example-org/tidewell/blob/9d47e2a1c6f03b85e7a4d2c91f60b38e5a7c4d10/canon/evidence/station-page/station-save-light-1440.png?raw=true" width="400" alt="station-save-light-1440 head"> |

**station-page / station-save, 1440 dark**

| Before                                                                                                                                                                                                          | After                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://github.com/example-org/tidewell/blob/3b91f04c2a6e7d18f5c0a9e4b27d6c13f8e05a92/canon/evidence/station-page/station-save-dark-1440.png?raw=true" width="400" alt="station-save-dark-1440 base"> | <img src="https://github.com/example-org/tidewell/blob/9d47e2a1c6f03b85e7a4d2c91f60b38e5a7c4d10/canon/evidence/station-page/station-save-dark-1440.png?raw=true" width="400" alt="station-save-dark-1440 head"> |

</details>

## What to look at

<!-- pr-checklist:start -->

**Save button**

- [ ] /stations/cascais, 390: tap Save → the permission prompt opens over the page, and the button reads Saved behind it → matches `tidewell/station-page/saved-390` in light and dark
- [ ] /stations/cascais, 390: tap Save, then decline the prompt → the station still reads Saved, and no banner nags about notifications
- [ ] /stations/peniche, after saving Cascais: tap Save → no second prompt opens

**Notification**

- [ ] from a phone with the app closed: tap a surge notification for Cascais → the station page opens at the advisory (local only)

**Shipping without a test:**

- A tap on a notification opens the station → end to end (Playwright)

<!-- pr-checklist:end -->

<!-- pr-evidence: head=9d47e2a1c6f03b85e7a4d2c91f60b38e5a7c4d10 -->

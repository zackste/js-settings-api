import Settings from "settings.js"

// Reverse direction toggle
const reverseSetting = Settings.Get('Layout.ReverseLayoutDirection')
const content = document.getElementById('content')
function toggleMainDirection() {
  content.classList.toggle('reverse')
}
reverseSetting.OnValueChange(() => toggleMainDirection())
if (reverseSetting.Value) {
  content.classList.add('reverse')
}

// Settings and class names
const colorSchemeDarkClassName = 'color-scheme-dark'
const checkedSetting = Settings.Get('Accessibility.DarkMode')

const highVisTogglesClassName = 'checkbox-toggles-highvis'
const highVisTogglesSetting = Settings.Get("Accessibility.HighVisToggles")

const disableAnimationClassName = 'disable-animation'
const enableAllAnimationsSetting = Settings.Get("Accessibility.EnableAllAnimations")

// Color scheme toggle
const darkModeCheckbox = document.getElementById('darkModeCheckbox')
darkModeCheckbox.checked = checkedSetting.Value == "checked"

/** @type {HTMLElement[]} A list of controls watching for state changes. */
const controlsToUpdate = []

function updateDarkMode(e) {
  e.classList.toggle(colorSchemeDarkClassName, /*force*/ darkModeCheckbox.checked)
}

// Watch for browser theme changes unless the user explicitly toggled the setting at any point.
function readPrefersDarkScheme() {
  if (checkedSetting.Value == checkedSetting.DefaultValue) {
    darkModeCheckbox.checked = window.matchMedia('(prefers-color-scheme:dark)').matches
  }
}
if (window.matchMedia) {
  readPrefersDarkScheme()
  window.matchMedia('(prefers-color-scheme:dark)').addEventListener("change", readPrefersDarkScheme)
}

// Update the selected theme when the user clicks the toggle.
function darkModeCheckboxChange() {
  document.querySelectorAll('link[media][href$=\'-dark.css\']').forEach((l) => l.media = darkModeCheckbox.checked ? '' : 'false')
  checkedSetting.Value = darkModeCheckbox.checked ? "checked" : "unchecked"
  controlsToUpdate.forEach((e) => updateDarkMode(e))
}
darkModeCheckbox.addEventListener("click", darkModeCheckboxChange)
if (checkedSetting.Value != checkedSetting.DefaultValue) {
  darkModeCheckboxChange()
}

/**
 * Update the style of the given element with the current UI configuration.
 * @param {HTMLElement} element The element being updated.
 * @param {boolean} watchForChanges True to update the control anytime the configuration changes. Default is false.
 * @returns A function to call when change watching needs to be halted or null if watchForChanges is false.
 */
export function applyUIConfig(element, watchForChanges = false) {
  /** @type {(()=>void)[]} */
  const unsub = []

  // High-visibility toggles
  const updateHighVisToggle = (e) => e.classList.toggle(highVisTogglesClassName, /*force*/ highVisTogglesSetting.Value)
  updateHighVisToggle(element)
  if (watchForChanges) { unsub.push(highVisTogglesSetting.OnValueChange(() => updateHighVisToggle(element))) }

  // Dark mode
  updateDarkMode(element)
  if (watchForChanges) {
    controlsToUpdate.push(element)
    unsub.push(() => controlsToUpdate.splice(controlsToUpdate.indexOf(element), 1))
  }

  // Disable animations
  const disableAnimations = (e) => e.classList.toggle(disableAnimationClassName, /*force*/ !enableAllAnimationsSetting.Value)
  disableAnimations(element)
  if (watchForChanges) { unsub.push(enableAllAnimationsSetting.OnValueChange(() => disableAnimations(element))) }

  return watchForChanges ? (() => unsub.forEach((u) => u())) : null
}

applyUIConfig(document.querySelector(":root"), /*watchForChanges*/ true)
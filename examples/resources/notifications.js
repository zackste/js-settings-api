// import tail from './tail.js'
import Settings, { Group, ObjectSettingStore, Setting } from 'settings.js'
import { createOptionSeparator, generateHtmlOptions } from 'util.js'
import { applyUIConfig } from 'ui.js'

const sounds = []
const speechFunctions = {}

const audioCtx = new window.AudioContext()
// Suspend audio context by default until user explicitly enables it
audioCtx.suspend()

let oscillator = audioCtx.createOscillator()
let volumeControl = audioCtx.createGain()
oscillator.connect(volumeControl)
volumeControl.connect(audioCtx.destination)
oscillator.start()
volumeControl.gain.value = 0

const gain = volumeControl.gain
const frequency = oscillator.frequency

// Initialize the audio status icon
document.addEventListener('DOMContentLoaded', () => {
  const statusFloater = document.querySelector('.status-floater')
  const audioOn = statusFloater.querySelector('.audio-on')
  const audioOff = statusFloater.querySelector('.audio-off')

  // Set initial state
  if (audioCtx.state === 'running') {
    statusFloater.classList.add('audio-enabled')
    statusFloater.classList.remove('audio-disabled')
  } else {
    statusFloater.classList.add('audio-disabled')
    statusFloater.classList.remove('audio-enabled')
  }

  // Add event listeners for audio icon clicks
  audioOn.addEventListener('click', toggleAudioContext)
  audioOff.addEventListener('click', toggleAudioContext)
})

// Function to toggle audio context state
function toggleAudioContext() {
  const statusFloater = document.querySelector('.status-floater')

  if (audioCtx.state === 'running') {
    audioCtx.suspend().then(() => {
      statusFloater.classList.remove('audio-enabled')
      statusFloater.classList.add('audio-disabled')
    })
  } else {
    audioCtx.resume().then(() => {
      statusFloater.classList.add('audio-enabled')
      statusFloater.classList.remove('audio-disabled')
      // Play a sound to indicate that audio is now enabled
      playSounds({ sound: 'assist' })
    })
  }
}

const messageRegEx = /^\[(.*)\] (?<message>.+)$/

let canSendNotifications = false

export function stopNotificationAudio() {
  frequency.value = 0
  gain.value = 0
}

// Only try and get the notification on page load. We don't need to keep asking.
Notification.requestPermission().then(((response) => {
  canSendNotifications = response === 'granted'
}).bind(this))

// tail.addEventListener('message', function ({ data }) {
//   data = JSON.parse(data)
//   onMessageEvent(data)
// })

/**
 * @typedef cueDetails
 * @property {string?} trigger The regular expression string to trigger on when matching messages.
 * @property {string?} regexOptions Options supplied to the regular expression constructor.
 * @property {boolean} disableToastPopup True to prevent the popup notification; otherwise, false.
 * @property {string?} sound The name of the sound to play when the trigger is matched.
 * @property {string?} fn The name of speech function to call when the trigger is matched.
 * @property {Object<string,string>?} fnStaticParameters Additional parameters to pass to `fn`.
 * @property {Array<string>?} dm numenoreq.com bot API keys to message when the trigger is matched.
 * @property {string} example An example message that can be used to test the trigger.
 * 
 * @typedef cue
 * @property {string} displayValue The readable name of the cue.
 * @property {cueDetails} value The details of the cue.
 * @property {boolean?} pseudoDisabled True to disable this cue entirely; otherwise, enabled.
 */

/**
 * @param {Object} data
 * @param {string} data.line
 * @param {boolean} data.isReplay
 */
function onMessageEvent(data) {
  /** @type {cue[]} */
  let triggers = Settings.Notifications.AlertTriggers
  if (!data.isReplay) {
    for (let cue of triggers.filter(cue => !cue.pseudoDisabled)) {
      if (testMessage(data.line ?? "", cue)) {
        break
      }
    }
  }
  return data
}

let lastNotificationMessage = null
let lastNotificationTimestamp = 0

/**
 * @param {string} line
 * @param {cue}
 */
function testMessage(line, { displayValue, value }) {
  let match = null
  const trigger = RegExp(value.trigger, value.regexOptions)
  // Only send notifications if it's not a replay
  if (match = line.match(trigger)) {
    let messageMatch = line.match(messageRegEx)
    let message = messageMatch && messageMatch.groups ? messageMatch.groups["message"] : null;

    // Attempt to debounce messages by ignoring repeated messages within the window specified by the Notifications.MessageSpamTimeout setting.
    const newTimestamp = Date.now()
    if (message !== lastNotificationMessage || (lastNotificationTimestamp + Settings.Notifications.MessageSpamTimeout * 1000) < newTimestamp) {
      triggerNotification(displayValue, value, message, match)
      lastNotificationMessage = message
      lastNotificationTimestamp = newTimestamp
    }
    else {
      // console.log("skipped")
    }
    return true
  }
  return false
}

/**
 * 
 * @param {string} name 
 * @param {cueDetails} cue 
 * @param {string} message 
 * @param {RegExpMatchArray} match 
 */
function triggerNotification(name, cue, message, match) {
  if (!cue.disableToastPopup) {
    sendNotification({
      title: name,
      body: message,
      // Skip the system sound if we can play our own
      silent: audioCtx.state === "running"
    })
  }

  if (cue.dm) {
    cue.dm.forEach(function (apikey) {
      fetch('https://bot.numenoreq.com/relay/alert', {
        method: 'PUT',
        mode: 'cors',
        headers: {
          Authorization: 'Bearer ' + apikey
        },
        body: JSON.stringify({
          title: name,
          body: message
        })
      })
    })
  }

  playSounds(cue, match)
}

/**
 * @param {cueDetails}
 * @param {RegExpMatchArray} match 
 */
export function playSounds({ fn, fnStaticParameters, sound }, match) {
  if (audioCtx.state !== "running") {
    return false;
  }

  let skipSound = false
  /** @type {import('./audio-info.js').speechFunction} */
  const resolvedFunc = speechFunctions[fn]
  if (resolvedFunc && resolvedFunc.fn) {
    const prefixedStaticParameters = resolvedFunc.parameters ? (fnStaticParameters ?? {}) : {}
    skipSound = resolvedFunc.fn(match, prefixedStaticParameters)
  }
  else if (fn) {
    console.warn(`Notification specified a sound function that is unknown: ${fn}`)
  }

  if (!skipSound) {
    const soundInstructions = sounds[sound]
    if (soundInstructions) {
      let now = audioCtx.currentTime
      for (let sound of soundInstructions) {
        executeAudioInstruction(sound, now)
      }
    }
    else if (sound) {
      console.warn(`Notification specified a sound that is unknown: ${sound}`)
    }
  }
}

function executeAudioInstruction(instruction, now) {
  if (instruction[0] == 'gain') {
    gain[instruction[1]](instruction[2], instruction[3] + now)
  } else if (instruction[0] == 'frequency') {
    frequency[instruction[1]](instruction[2], instruction[3] + now)
  } else {
    console.error('unknown audio instruction: ', instruction[0])
  }
}

export function sendNotification({ title, body, silent, duration = null }) {
  if (!title) {
    title = document.title
  }
  if (duration == null || duration <= 0) {
    duration = Settings.Notifications.PopupDuration * 1000 ?? 0
  }

  if (duration > 0) {
    const notice = new Notification(title, {
      body,
      silent,
      "icon": "/favicon.ico",
    })
    setTimeout(() => notice.close(), duration)
  }
}

// One-time conversion from parameter array to object with named parameters.
for (let key in (Settings.Notifications.AlertTriggers ?? {})) {
  /** @type {cue} */
  let cue = Settings.Notifications.AlertTriggers[key]
  if (Array.isArray(cue?.value?.fnStaticParameters)) {
    if (cue?.value?.fn === 'speakStatic') {
      if (cue.value.fnStaticParameters.length === 0) {
        cue.value.fnStaticParameters = {}
      }
      else {
        cue.value.fnStaticParameters = {
          'staticPhrase': cue.value.fnStaticParameters[0]
        }
      }
    }
  }
}

export class CueEditor extends HTMLElement {
  /** @type {cue} */
  #originalCueSnapshot
  /** @type {cue} */
  #cue
  /** @type {HTMLFormElement} */
  #rootForm
  /** @type {HTMLInputElement} */
  #displayNameInput
  /** @type {HTMLInputElement} */
  #triggerInput
  /** @type {HTMLInputElement} */
  #regularExpressionFlags
  /** @type {HTMLInputElement} */
  #disableToast
  /** @type {HTMLInputElement} */
  #sound
  /**
   * @typedef {Object.<string, import('./audio-info.js').speechFunction>} speechFunc
   *
   * @type {import('../../src/settings.js').HTMLSelectElementWithExtendedOptions<speechFunc>}
   */
  #speechFunction
  /** @type {HTMLParagraphElement} */
  #speechFunctionParameters
  /** @type {HTMLInputElement} */
  #dm
  /** @type {HTMLInputElement} */
  #example
  /** @type {boolean} */
  #initialized = false

  constructor() {
    super()
  }

  connectedCallback() {
    if (this.#initialized && this.children.length > 0) {
      return
    }

    const form = this.#rootForm = this.appendChild(document.createElement('form'))

    const displayValueWrapper = form.appendChild(this.#createInputWrapper(
      'Enter a name for the notification.'
    ))
    {
      const input = this.#displayNameInput = displayValueWrapper.appendChild(document.createElement('input'))
      input.type = 'text'
      input.required = true
      input.minLength = 1
      input.addEventListener('change', (ev) => {
        input.setCustomValidity("")
        this.#onChange(ev, (value) => this.#cue.displayValue = value)
      })
    }

    const triggerWrapper = form.appendChild(this.#createInputWrapper(
      'Enter triggering regular expression to match. Some speech functions expect at least one capture group. Common capture groups are "speaker", "audience", and "phrase".'
    ))
    {
      const moreInfoLink = triggerWrapper.firstChild.appendChild(document.createElement('a'))
      moreInfoLink.href = 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions#writing_a_regular_expression_pattern'
      moreInfoLink.target = '_blank'
      moreInfoLink.title = 'More information on this field.'
      moreInfoLink.innerText = '⧉'
      const input = this.#triggerInput = triggerWrapper.appendChild(document.createElement('input'))
      input.type = 'text'
      input.required = true
      input.minLength = 1
      input.addEventListener('change', (ev) => {
        try {
          new RegExp(input.value)
          input.setCustomValidity("")
        }
        catch {
          input.setCustomValidity("Value must be a valid regular expression")
        }
        this.#onChange(ev, (value) => this.#cue.value.trigger = value)
      })
    }

    const regexOptionsWrapper = form.appendChild(this.#createInputWrapper(
      'Enter flags for the triggering regular expression.'
    ))
    {
      const moreInfoLink = regexOptionsWrapper.firstChild.appendChild(document.createElement('a'))
      moreInfoLink.href = 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions#advanced_searching_with_flags'
      moreInfoLink.target = '_blank'
      moreInfoLink.title = 'More information on this field.'
      moreInfoLink.innerText = '⧉'
      const input = this.#regularExpressionFlags = regexOptionsWrapper.appendChild(document.createElement('input'))
      input.type = 'text'
      input.minLength = 0
      input.addEventListener('change', (ev) => {
        try {
          new RegExp('', input.value)
          input.setCustomValidity("")
        }
        catch {
          input.setCustomValidity("Value must be regular expression flags")
        }
        this.#onChange(ev, (value) => this.#cue.value.regexOptions = value)
      })
    }

    const disableToastWrapper = form.appendChild(document.createElement('p'))
    {
      const description = disableToastWrapper.appendChild(document.createElement('label'))
      description.appendChild(document.createTextNode('Disable the notification pop-up.'))

      const input = this.#disableToast = disableToastWrapper.appendChild(document.createElement('input'))
      input.classList.add('checkbox-toggle')
      input.style.alignSelf = 'center'
      input.type = 'checkbox'
      input.addEventListener('change', (ev) => this.#onChange(ev, () => this.#cue.value.disableToastPopup = input.checked))
    }

    const soundWrapper = form.appendChild(this.#createInputWrapper(
      'Select the sound that should play. Some speech functions will disable this.'
    ))
    {
      const input = this.#sound = soundWrapper.appendChild(document.createElement('select'))

      // Placeholder (default option)
      let defaultOption = document.createElement('option')
      defaultOption.value = ''
      defaultOption.innerText = 'No sound'
      defaultOption.selected = true
      input.append(defaultOption)
      input.append(createOptionSeparator())
      input.append(...generateHtmlOptions(Object.keys(sounds)))

      input.addEventListener('change', (ev) => this.#onChange(ev, (value) => this.#cue.value.sound = value))
    }

    const fnWrapper = form.appendChild(this.#createInputWrapper(
      'Select the speech function to use.'
    ))
    {
      const input = this.#speechFunction = fnWrapper.appendChild(document.createElement('select'))

      // Placeholder (default option)
      let defaultOption = document.createElement('option')
      defaultOption.value = ''
      defaultOption.innerText = 'No speech'
      defaultOption.selected = true
      input.appendChild(defaultOption)
      input.appendChild(createOptionSeparator())
      input.append(...generateHtmlOptions(Object.entries(speechFunctions), {
        textSelector: ([key]) => key,
        descriptionSelector: ([_key, value]) => value.description,
        valueSelector: ([key]) => key,
      }))

      input.addEventListener('change', (ev) => {
        this.#refreshSpeechParametersChecks()
        this.#onChange(ev, (value) => this.#cue.value.fn = value)
      })
    }

    this.#speechFunctionParameters = form.appendChild(document.createElement('p'))
    this.#refreshSpeechParametersChecks()

    // WARNING: Do not put "required" properties that do not have defaults in here. Since these are hidden by default,
    // this could make validation failures harder on the user.
    const advancedWrapper = form.appendChild(document.createElement('details'))
    {
      advancedWrapper.appendChild(document.createElement('summary')).innerText = "Advanced"
      advancedWrapper.style.cursor = 'pointer'
      advancedWrapper.style.border = '#888888 1px solid'
      advancedWrapper.style.borderRadius = '2px'
      advancedWrapper.style.padding = '0px 5px'

      const dmWrapper = advancedWrapper.appendChild(this.#createInputWrapper(
        `Optionally specify one or more API keys to message when the trigger is matched. Separate API keys with commas. APIs will be sent the name specified above and the message portion of the triggering line as extracted from \`${messageRegEx}\`.`
      ))
      {
        const permittedRegEx = /^(\s*[0-9a-fA-F]{64}\s*,?)*\s*$/
        const input = this.#dm = dmWrapper.appendChild(document.createElement('input'))
        input.type = 'text'
        // input.pattern = /^(\s*[0-9a-fA-F]{64}\s*,?)*\s*$/.source
        input.addEventListener('change', (ev) => {
          if (permittedRegEx.test(input.value)) {
            input.setCustomValidity("")
          }
          else {
            input.setCustomValidity("Value must be zero or more 64 character hex strings separated by commas.")
            input.reportValidity()
          }
          this.#onChange(ev, (value) => {
            const newDmList = value.split(',').map(value => value.trim()).filter(value => (value ?? '').length > 0)
            this.#cue.value.dm = newDmList.length > 0 ? newDmList : undefined
          })
        })
      }
    }

    const exampleWrapper = form.appendChild(this.#createInputWrapper(
      'Give an example message that matches the trigger.'
    ))
    {
      const input = this.#example = exampleWrapper.appendChild(document.createElement('input'))
      input.type = 'text'
      input.addEventListener('change', (ev) => this.#onChange(ev, (value) => this.#cue.value.example = value))

      const testButton = exampleWrapper.appendChild(document.createElement('button'))
      testButton.type = 'button'
      testButton.innerText = '🔊'
      testButton.title = 'Test this notification configuration on the specified example message.'
      testButton.addEventListener('click', () => {
        try {
          testMessage(input.value, this.#cue)
          input.setCustomValidity('')
        }
        catch (e) {
          input.setCustomValidity('An error occurred with these parameters. See the console for more information.')
          input.reportValidity()
          console.error(e)
        }
      })
    }

    const cancelWrapper = form.appendChild(document.createElement('p'))
    {
      const cancelButton = cancelWrapper.appendChild(document.createElement('button'))
      cancelButton.type = 'button'
      cancelButton.innerText = 'Cancel'
      cancelButton.title = 'Undo changes and dismiss.'
      cancelButton.addEventListener('click', () =>
        this.closest('modal-dialog')?.dismiss(this, /*force*/ true)
      )
    }

    this.#initialized = true
    this.setCue()
  }

  #createInputWrapper(descriptionText) {
    const wrapper = document.createElement('p')
    const descriptionLabel = wrapper.appendChild(document.createElement('label'))
    descriptionLabel.appendChild(document.createTextNode(descriptionText))
    return wrapper
  }

  #refreshSpeechParametersChecks() {
    this.#speechFunctionParameters.innerHTML = ''
    this.#speechFunctionParameters.style.display = 'none'
    if (this.#speechFunction) {
      /** @type {[string, import('./audio-info.js').speechFunction]} */
      let [_speechFunction, funcParameters] = this.#speechFunction?.selectedOptions[0].rawValue ?? []
      if (funcParameters && funcParameters.parameters) {
        this.#speechFunctionParameters.style.display = 'block'

        if (this.#cue?.value && !this.#cue.value.fnStaticParameters) {
          this.#cue.value.fnStaticParameters = {}
        }

        const description = this.#speechFunctionParameters.appendChild(document.createElement('label'))
        description.append('Speech function parameters')

        const wrapper = this.#speechFunctionParameters.appendChild(document.createElement('p'))
        wrapper.style.paddingLeft = '2em'

        for (let name in (funcParameters.parameters ?? {})) {
          const parameter = funcParameters.parameters[name]
          const description = wrapper.appendChild(document.createElement('label'))
          description.append(parameter.description ?? name)
          const input = wrapper.appendChild(document.createElement('input'))
          input.type = 'text'
          input.required = parameter.required
          const originalParameters = this.#originalCueSnapshot?.value?.fnStaticParameters ?? {}
          input.value = (this.#cue?.value?.fnStaticParameters ?? {})[name] ?? originalParameters[name] ?? (!parameter.required && parameter.default ? parameter.default : "")
          input.addEventListener('change', (ev) =>
            this.#onChange(ev, () =>
              this.#cue.value.fnStaticParameters[name] = input.value
            )
          )
        }
      }
    }
  }

  setCue(cue) {
    if (cue) {
      if (!cue.value) {
        cue.value = {}
      }
      this.#cue = cue
      this.#originalCueSnapshot = structuredClone(cue)
    }

    if (this.#initialized) {
      this.#displayNameInput.value = this.#cue.displayValue ?? ''
      this.#triggerInput.value = this.#cue.value?.trigger ?? ''
      this.#regularExpressionFlags.value = this.#cue.value?.regexOptions ?? ''
      this.#disableToast.checked = this.#cue.value?.disableToastPopup ?? false
      this.#sound.value = this.#cue.value?.sound ?? ''
      this.#speechFunction.value = this.#cue.value?.fn ?? ''
      this.#dm.value = (this.#cue.value?.dm ?? []).join(',')
      this.#example.value = this.#cue.value?.example ?? ''
      this.#refreshSpeechParametersChecks()
    }
  }

  getCurrentCue() {
    return structuredClone(this.#cue)
  }

  reportValidity(
    /** @type {Setting} */
    setting
  ) {
    const existingEntry = setting.Value.find(item => item.displayValue.localeCompare(this.#cue.displayValue, undefined, { sensitivity: 'accent' }) == 0)
    if (this.#originalCueSnapshot.displayValue !== this.#cue.displayValue && existingEntry) {
      this.#displayNameInput.setCustomValidity("An alert already exists with this name.")
    }
    return this.#rootForm.reportValidity()
  }

  /**
   * @param {(any)=>void} setter 
   * @param {Event} ev 
   */
  #onChange(ev, setter) {
    if (ev.target.reportValidity()) {
      setter(ev.target.value)
    }
  }
}
window.customElements.define("cue-editor", CueEditor)

/**
 * @template {GroupSettingEditorModal} [TEditor=GroupSettingEditorModal] The editor
 * 
 * @callback customValidator Custom validator when changes occur.
 * @param {Event} changeEvent The source change event.
 * @param {HTMLElement} element The source input element.
 * @param {Setting} sourceSetting The source setting.
 * @param {Group} group The setting group.
 *    Note: the group name should be empty if the setting is at the root.
 * @param {TEditor} editor The parent editor control or dialog.
 * @returns {void} No return.
 */

/**
 * @callback customFactory Custom editor factory.
 * @param {Setting} sourceSetting The source setting.
 * @param {Group} group The setting group. Note: the group name should be empty if updating an object using ObjectSettingStore.
 * @returns {HTMLElement} The instantiated editor element.
 */

/**
 * @event GroupSettingEditorModal#changesuccess A successful change event when the GroupSettingEditorModal
 *    successfully saves changes.
 * @type {CustomEvent}
 * @property {Object} detail
 * @property {Group} detail.group The group of settings that was updated.
 */

/**
 * @typedef GroupSettingEditorModalConfiguration
 * @property {string?} tag Optional tag with which to filter settings.
 * @property {customFactory?} customFactory Optional function called to create settings.
 * @property {controlCreatedCallback?} controlCreatedCallback Optional callback function called when an editor element
 *    has been instantiated.
 * @property {customValidator?} customValidator Optional callback function called to validate editor elements.
 */

export class GroupSettingEditorModal extends HTMLElement {
  static EDITOR_FACTORY_FIELD = 'editorFactory'
  static VALIDATE_EDITOR_CHANGE_FIELD = 'validateEditorValueChange'

  /** @type {HTMLDivElement} */
  #editorHolder
  /** @type {Object<string,{editor:HTMLElement,holder:HTMLParagraphElement}>} */
  #allEditors = []
  /** @type {HTMLDivElement} */
  #customButtonHolder
  /** @type {Group} */
  #group
  /** @type {GroupSettingEditorModalConfiguration?} */
  #configuration
  #connected = false

  constructor() {
    super()

    const root = this.attachShadow({ mode: 'open' })
    const toggleCss = root.appendChild(document.createElement('link'))
    toggleCss.rel = 'stylesheet'
    toggleCss.href = 'resources/toggle.css'
    const rawStyle = root.appendChild(document.createElement('style'))
    rawStyle.innerHTML = `
    input[type=checkbox] {
      align-self: center;
    }
    `

    this.#editorHolder = root.appendChild(document.createElement('div'))
    this.#editorHolder.classList.add('checkbox-toggles')

    const buttonHolder = root.appendChild(document.createElement('div'))
    buttonHolder.style.textAlign = 'center'
    this.#customButtonHolder = buttonHolder.appendChild(document.createElement('p'))

    const cancelButton = buttonHolder.appendChild(document.createElement('button'))
    {
      cancelButton.type = 'button'
      cancelButton.innerText = 'Cancel'
      cancelButton.title = 'Undo changes and dismiss.'
      cancelButton.addEventListener('click', () =>
        this.closest('modal-dialog')?.dismiss(this, /*force*/ true)
      )
    }
  }

  connectedCallback() {
    if (!this.#connected) {
      this.#connected = true
      this.addEventListener('dismiss', (ev) => {
        // Check if we're being cancelled since if this is false, we're being cancelled already.
        if (ev.cancelable) {
          if (this.reportValidity()) {
            if (this.#group) {
              this.#group.Save()

              const changeSuccessEvent = new CustomEvent('changesuccess', {
                cancelable: false,
                detail: {
                  group: this.#group,
                },
              })
              this.dispatchEvent(changeSuccessEvent)
            }
          }
          else {
            ev.preventDefault()
          }
        }
      }, {})
    }

    this.#redrawControls()
  }

  /**
   * @template {HTMLElement} [TEditorElement=HTMLElement] The specific HTMLElement type returned by valueEditorElement.
   * 
   * @callback controlCreatedCallback 
   * @param {import('../../src/settings.js').settingValueEditorConfiguration<TEditorElement>?} editor 
   * @param {TEditorElement} editorElement 
   * @param {Setting} setting 
   * @param {Group} parentGroup 
   * @param {boolean} isCustomCreated 
   * @returns {void} 
   */
  /**
   * 
   * @param {Group} settingGroup 
   * @param {GroupSettingEditorModalConfiguration?} configuration 
   */
  initialize(settingGroup, configuration = {}) {
    this.#group = settingGroup
    this.#configuration = configuration ?? {}

    if (this.isConnected) {
      this.#redrawControls()
    }
  }

  #redrawControls() {
    if (this.isConnected) {
      applyUIConfig(this)
    }

    this.#editorHolder.innerHTML = ''

    /** @type {Setting[]} */
    let advanced = []
    let advancedNested = []

    // Recursively enumerate the setting tree with a depth-first expansion to a flat list
    // TODO: We could group nested settings like we do for the options panel.
    const tag = this.#configuration.tag
    for (let setting of this.#group.Enumerate(/*settingsOnly*/ true)) {
      // If we don't have a tag filter, only empty tags or the default tag will be shown.
      // If we do have a tag filter, all tags in the filter must match.
      if (!tag && (setting.Tags.size == 0 || setting.Tags.has(Settings.IncludeAllSettingsTag)) || tag && setting.Tags.has(tag)) {
        this.#editorHolder.appendChild(this.#createSettingEditor(setting))
      }
      else if (setting.Tags.has('advanced-nested')) {
        advancedNested.push(setting)
      }
      else if (setting.Tags.has('advanced')) {
        advanced.push(setting)
      }
    }

    if (advancedNested.length > 0) {
      const newConfig = Object.assign({}, this.#configuration)
      newConfig.tag = "advanced-nested"
      const advancedEditor = new GroupSettingEditorModal()
      advancedEditor.initialize(this.#group, newConfig)
      this.addButton("Advanced", () => document.querySelector('modal-dialog').show(advancedEditor))
    }

    if (advanced.length > 0) {
      const scopedParent = this.#editorHolder.appendChild(document.createElement('details'))
      {
        scopedParent.appendChild(document.createElement('summary')).innerText = "Advanced"
        scopedParent.style.cursor = 'pointer'
        scopedParent.style.border = '#888888 1px solid'
        scopedParent.style.borderRadius = '2px'
        scopedParent.style.padding = '0px 5px'
      }
      for (let setting of advanced) {
        scopedParent.appendChild(this.#createSettingEditor(setting))
      }
    }
  }

  /**
   * 
   * @param {string} settingKey 
   */
  redraw(settingKey) {
    const setting = this.#group.Get(settingKey)
    if (!setting) {
      throw Error("Requested setting does not exist.")
    }
    const oldEditor = this.#allEditors[settingKey]
    if (!oldEditor) {
      throw Error("Requested setting must have previously been rendered.")
    }
    const newEditorContainer = this.#createSettingEditor(setting)
    oldEditor.holder.replaceWith(newEditorContainer)
  }

  #createSettingEditor(/**@type {Setting}*/ setting) {
    let editor
    /** @type {HTMLElement?} */
    let editorElement
    let isCustomCreated = false
    /** @type {customFactory?} */
    let customFactory = setting.CustomConfiguration[GroupSettingEditorModal.EDITOR_FACTORY_FIELD]
    if (customFactory) {
      editorElement = customFactory(setting, this.#group)
      isCustomCreated = true
    }
    else if (this.#configuration.customFactory) {
      editorElement = this.#configuration.customFactory(setting, this.#group)
      isCustomCreated = !!editorElement
    }
    // If we don't have an element and it isn't the result of a custom factory denying the element creation, try the
    // default factory.
    if (!editorElement && !isCustomCreated) {
      editor = setting.CreateValueEditor()
      editorElement = editor.valueEditorElement
    }

    if (this.#configuration.controlCreatedCallback) {
      this.#configuration.controlCreatedCallback(editor, editorElement, setting, this.#group, isCustomCreated)
    }

    /** @type {customValidator?} */
    let customValidator = setting.CustomConfiguration[GroupSettingEditorModal.VALIDATE_EDITOR_CHANGE_FIELD] ?? this.#configuration.customValidator
    if (customValidator) {
      editorElement?.addEventListener("input", (_ev) => { if (editorElement.setCustomValidity) { editorElement.setCustomValidity("") } })
      editorElement?.addEventListener("change", (ev) => customValidator(ev, editorElement, setting, this.#group, this))
    }

    const settingHolder = document.createElement('p')
    {
      if (editorElement) {
        settingHolder.style.display = 'flex'
        settingHolder.style.flexDirection = 'column'
        const settingLabel = settingHolder.appendChild(document.createElement('label'))
        settingLabel.innerHTML = setting.Description
        settingHolder.append(editorElement)

        editorElement.title = `${setting.DisplayName}: ${settingLabel.innerText}`
      }

      this.#allEditors[setting.Key] = {
        editor: editorElement,
        holder: settingHolder
      }
    }

    return settingHolder
  }

  getEditorByName(key) {
    return this.#allEditors[key]?.editor
  }

  #buildButton(text, clickHandler, title = null) {
    const newButton = document.createElement('button')
    {
      newButton.type = 'button'
      newButton.innerText = text
      if (title) {
        newButton.title = title
      }
      newButton.addEventListener('click', clickHandler)
    }
    return newButton
  }

  addButton(text, clickHandler, title = null) {
    this.#customButtonHolder.appendChild(this.#buildButton(text, clickHandler, title))
  }

  isChanged() {
    for (let setting of this.#group) {
      if (setting.Stale) {
        return true
      }
    }
    return false
  }

  getCurrentValue() {
    if (this.reportValidity()) {
      return this.#group.toJSON()
    }
    else {
      throw new Error("Validation error occurred")
    }
  }

  reportValidity() {
    for (let key in this.#allEditors) {
      let editor = this.#allEditors[key].editor
      if (this.#editorHolder.contains(editor) && editor.reportValidity && !editor.reportValidity()) {
        return false
      }
    }
    return true
  }
}
window.customElements.define("group-modaleditor", GroupSettingEditorModal)

export function createCueEditor(currentValue, changeSuccessCallback, parentSetting) {
  const settingGroup = Group.CreateFromConfiguration('', {
    store: new ObjectSettingStore(currentValue),
    cachePolicy: { load: 'initial', save: 'explicit', stale: 'exceptrestore' },
    settings: {
      displayValue: {
        type: 'string',
        description: 'Enter a name for the notification.',
        displayName: 'Name',
        minLength: 1,
        validateEditorValueChange: (_changeEvent, element, sourceSetting, _group) => {
          if (sourceSetting.Stale && sourceSetting.Value != sourceSetting.DefaultValue) {
            const existingEntries = parentSetting.Value.filter(item => item.displayValue.localeCompare(sourceSetting.Value, undefined, { sensitivity: 'accent' }) == 0)
            if (existingEntries.length > 0) {
              element.setCustomValidity("An entry already exists for this value.")
              element.reportValidity()
            }
          }
        }
      },
      value: {
        settings: {
          trigger: {
            type: 'string',
            description: 'Enter triggering regular expression to match. Some speech functions expect at least one capture group. Common capture groups are "speaker", "audience", and "phrase".' +
              '<a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions#writing_a_regular_expression_pattern" target="_blank" title="More information on this field.">⧉</a>',
            displayName: 'Trigger regex',
            minLength: 1,
            validateEditorValueChange: (_ce, element, _sourceSetting, _group) => {
              try {
                new RegExp(element.value)
              }
              catch {
                element.setCustomValidity("Value must be a valid regular expression")
              }
              element.reportValidity()
            }
          },
          regexOptions: {
            type: 'string',
            description: 'Enter flags for the triggering regular expression.' +
              '<a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions#advanced_searching_with_flags" target="_blank" title="More information on this field.">⧉</a>',
            displayName: 'Regex flags',
            validateEditorValueChange: (_ce, element, _sourceSetting, _group) => {
              try {
                new RegExp('', element.value)
              }
              catch {
                element.setCustomValidity("Value must be regular expression flags")
              }
              element.reportValidity()
            }
          },
          disableToastPopup: {
            type: 'bool',
            description: 'Disable the notification pop-up.',
            displayName: 'Disable pop-up'
          },
          sound: {
            type: 'select',
            description: 'Select the sound that should play. Some speech functions will disable this.',
            displayName: 'Alert sound',
            editorFactory: (setting, _group) => {
              let editor = setting.CreateValueEditor()
              let editorElement = editor.valueEditorElement

              // Placeholder (default option)
              let defaultOption = document.createElement('option')
              defaultOption.value = ''
              defaultOption.innerText = 'No sound'
              defaultOption.selected = true
              editorElement.append(defaultOption)
              editorElement.append(createOptionSeparator())
              editorElement.append(...generateHtmlOptions(Object.keys(sounds)))

              // Update the displayed value since we deferred specifying the valid options.
              if (setting.Value) {
                editorElement.value = setting.Value
              }

              return editorElement
            }
          },
          fn: {
            type: 'select',
            description: 'Select the speech function to use.',
            displayName: 'Speech function',
            editorFactory: (setting) => {
              let editor = setting.CreateValueEditor()
              let editorElement = editor.valueEditorElement

              // Placeholder (default option)
              let defaultOption = document.createElement('option')
              defaultOption.value = ''
              defaultOption.innerText = 'No speech'
              defaultOption.selected = true
              editorElement.append(defaultOption)
              editorElement.append(createOptionSeparator())
              editorElement.append(...generateHtmlOptions(Object.entries(speechFunctions), {
                textSelector: ([key]) => key,
                descriptionSelector: ([_key, value]) => value.description,
                valueSelector: ([key]) => key,
              }))

              // Update the displayed value since we deferred specifying the valid options.
              if (setting.Value) {
                editorElement.value = setting.Value
              }

              return editorElement
            },
            validateEditorValueChange: (_ce, _element, _setting, _group, editor) => {
              editor.redraw('value.fnStaticParameters')
            }
          },
          fnStaticParameters: {
            type: 'string',
            description: 'Speech function parameters',
            displayName: 'Speech parameters',
            editorFactory: (setting) => {
              const paramContainer = document.createElement('div')
              paramContainer.style.paddingLeft = '2em'
              const params = speechFunctions[settingGroup.Get('value.fn').Value]?.parameters
              if (params) {
                for (let paramName in params) {
                  let wrapper = paramContainer.appendChild(document.createElement('p'))
                  wrapper.style.display = 'grid'
                  let param = params[paramName]
                  let label = wrapper.appendChild(document.createElement('label'))
                  label.append(document.createTextNode(param.description))
                  let input = wrapper.appendChild(document.createElement('input'))
                  input.type = 'text'
                  input.required = param.required
                  input.value = (setting.Value ?? {})[paramName] ?? (!param.required && param.default ? param.default : "")
                  input.addEventListener('change', (ev) => {
                    if (ev.target.reportValidity()) {
                      if (!setting.Value) {
                        setting.Value = {}
                      }
                      setting.Value[paramName] = input.value
                    }
                  })
                }
              }
              return paramContainer.children.length > 0 ? paramContainer : null
            }
          },
          dm: {
            type: 'string',
            description: `Optionally specify one or more numenoreq.com bot API keys to message when the trigger is matched. Separate API keys with commas. APIs will be sent the name specified above and the message portion of the triggering line as extracted from \`${messageRegEx}\`.`,
            displayName: 'NumenorEQ keys',
            pattern: '^(\\s*[0-9a-fA-F]{64}\\s*,?)*\\s*$',
            tags: ['advanced-nested'],
            validateEditorValueChange: (_ce, /**@type {HTMLInputElement}*/ element) => {
              if (!element.checkValidity()) {
                // Make the error details easier to understand by overriding the message.
                element.setCustomValidity("Value must be zero or more 64 character hex strings separated by commas.")
              }
              element.reportValidity()
            }
          },
          example: {
            type: 'string',
            description: 'Give an example message that matches the trigger.',
            displayName: 'Example',
            validateEditorValueChange: (_ce, element, _setting, group) => {
              testMessage(element.value, group.toJSON({ grouped: true }))
            }
          }
        }
      }
    }
  }, {})

  /** @type {GroupSettingEditorModal} */
  const editor = document.createElement('group-modaleditor')
  editor.addEventListener('changesuccess', (e) => changeSuccessCallback(settingGroup.Store.State))
  editor.initialize(settingGroup)

  editor.addButton(
    '🔊',
    () => {
      const exampleEditor = editor.getEditorByName('value.example')
      try {
        testMessage(settingGroup.Get('value.example').Value, settingGroup.toJSON({ grouped: true }))
        exampleEditor.setCustomValidity('')
      }
      catch (e) {
        exampleEditor.setCustomValidity('An error occurred with these parameters. See the console for more information.')
        exampleEditor.reportValidity()
        console.error(e)
      }
    },
    'Test this notification configuration on the specified example message.')

  return editor
}

/**
 * @typedef assignedVoice A voice assignment.
 * @property {string?} value The speaker assigned to the voice.
 * @property {string?} voice The URI of the voice assigned to the speaker.
 */

export function createAssignedVoiceEditor(currentValue, changeSuccessCallback, setting) {
  const settingGroup = Group.CreateFromConfiguration('', {
    store: new ObjectSettingStore(currentValue),
    cachePolicy: { load: 'initial', save: 'explicit', stale: 'exceptrestore' },
    settings: {
      value: {
        type: 'string',
        description: 'Enter the name of the assignee.',
        displayName: 'Speaker',
        minLength: 1,
        validateEditorValueChange: (_changeEvent, element, sourceSetting, _group) => {
          if (sourceSetting.Stale && sourceSetting.Value != sourceSetting.DefaultValue) {
            const existingEntries = setting.Value.filter(item => item.value.localeCompare(sourceSetting.Value, undefined, { sensitivity: 'accent' }) == 0)
            if (existingEntries.length > 0) {
              element.setCustomValidity("An entry already exists for this user.")
              element.reportValidity()
            }
          }
        }
      },
      voice: {
        type: "select",
        description: "Select the voice to be used for the specified speaker.",
        displayName: "Select a voice"
      }
    }
  }, {})

  /** @type {GroupSettingEditorModal} */
  const editor = document.createElement('group-modaleditor')

  const updateVoices = () => settingGroup.Get('voice').Options = Settings.Get("Notifications.Voice.AssignedVoicesSelector").Options
  const unsub = Settings.Get("Notifications.Voice.AssignedVoicesSelector").OnValueChange(() => updateVoices())
  editor.addEventListener('dismiss', (_e) => unsub())
  updateVoices()

  editor.addEventListener('changesuccess', (_e) => changeSuccessCallback(settingGroup.Store.State))
  editor.initialize(settingGroup)

  editor.addButton(
    '🔊',
    () => {
      const utterance = new SpeechSynthesisUtterance('The quick brown fox jumped over the lazy dog.')
      utterance.voice = speechSynthesis.getVoices().find(voice => voice.voiceURI === settingGroup.Get('voice').Value)
      if (utterance.voice) {
        speechSynthesis.speak(utterance)
      }
    },
    'Speak a sample message with the selected voice.')

  return editor
}

/**
 * Replaces part of the given phrase using the given rule.
 * @param {import('../../src/settings.js').ListViewValue<string>} acronym The replacement parameters.
 * @param {string} phrase The original phrase.
 * @returns {string} The adjusted phrase.
 */
export function replaceAcronym(acronym, phrase) {
  const regex = new RegExp(`(?<=^|\\b|\\W)${acronym.displayValue}(?=\\W|\\b|$)`, "gi")
  phrase = phrase.replace(regex, acronym.value)
  return phrase
}

export function createAcronymEditor(currentValue, changeSuccessCallback) {
  const settingGroup = Group.CreateFromConfiguration('', {
    store: new ObjectSettingStore(currentValue),
    cachePolicy: { load: 'initial', save: 'explicit', stale: 'exceptrestore' },
    settings: {
      displayValue: {
        type: 'string',
        description: 'Enter the acronym or regular expression to match.<br>' +
          'Text will be matched globally with case-insensitive matching within word boundaries.<br>' +
          'Regular expression: ' +
          '<code>/<span title="Non-capturing sub-group">(?<=^|\\b|\\W)</span><span title="The search string or expression specified">value</span><span title="Non-capturing sub-group">(?=\\W|\\b|$)</span>/<span title="Global and case-insensitive search">gi</span><code>',
        displayName: 'Search string',
        minLength: 1,
        validateEditorValueChange: (_changeEvent, element, _sourceSetting, _group) => {
          if (element.checkValidity()) {
            try {
              new RegExp(element.value)
            }
            catch (e) {
              element.setCustomValidity(e)
            }
            element.reportValidity()
          }
        }
      },
      value: {
        type: 'string',
        description: 'Enter replacement or expanded description string.',
        displayName: 'Replacement string'
      },
      example: {
        type: 'string',
        description: 'Enter an example phrase that contains the acronym or phrase to be repalced.',
        displayName: 'Example'
      }
    }
  }, {})

  /** @type {GroupSettingEditorModal} */
  const editor = document.createElement('group-modaleditor')
  editor.addEventListener('changesuccess', (_e) => changeSuccessCallback(settingGroup.Store.State))
  editor.initialize(settingGroup)

  editor.addButton(
    '🔊',
    () => {
      const exampleEditor = editor.getEditorByName('example')
      try {
        let basePhrase = settingGroup.Get('example').Value ?? settingGroup.Get('value').Value ?? ""
        let resolvedPhrase = replaceAcronym(settingGroup.toJSON({ grouped: true }), basePhrase)
        let utterance = new SpeechSynthesisUtterance(resolvedPhrase)
        utterance.voice = speechSynthesis.getVoices().find(voice => voice.voiceURI === Settings.Notifications.Voice.VoiceForNonCharacters)
        speechSynthesis.speak(utterance)
        exampleEditor.setCustomValidity('')
      }
      catch (e) {
        exampleEditor.setCustomValidity('An error occurred with these parameters. See the console for more information.')
        exampleEditor.reportValidity()
        console.error(e)
      }
    },
    'Test this configuration on the specified example message.')

  return editor
}

import { pubsub, generateHtmlOptions, getSprllingSugjeschyuns } from './util.js'

// Import assertions are currently not supported for Firefox:
// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/import#browser_compatibility
// https://bugzilla.mozilla.org/show_bug.cgi?id=1736059
import settingsDefinitions from 'settings.json' with { type: 'json' }



// let request = new XMLHttpRequest()
// request.open('GET', './settings.json', /*async*/ false)
// request.send(null)
// let settingsDefinitions = JSON.parse(request.responseText)



// let response = await fetch('./settings.json')
// let settingsDefinitions = await response.json()



// let settingsDefinitions = {}



// TODO: Add should have better support for custom types (Settings.prototype.constructor)
// TODO: What happens when a setting has no defined group? It overwrites the previous setting when adding more :(
// TODO: Migration functionality to move a setting from one store to another

const loadParameters = Object.fromEntries(new URL(import.meta.url).searchParams.entries())
console.log(`Loading settings with parameters: ${JSON.stringify(loadParameters)}`)

const loadSettingsJsonParam = 'loadsettings'
if (loadSettingsJsonParam in loadParameters) {
  let response = await fetch(loadParameters[loadSettingsJsonParam])
  settingsDefinitions = await response.json()
}

// Clear all settings by adding 'clearsettings' to the webpage URL search parameters. The value will be removed and the
// page will immediately reload after settings are cleared to prevent accidental subsequent clearing.
// ex: http://localhost:8080/?clearsettings
const clearSettingsParam = 'clearsettings'
if (new URL(window.location.href).searchParams.has(clearSettingsParam)) {
  setTimeout(() => {
    for (let settingOrGroup of Settings.Instance.Enumerate(/*settingsOnly*/ true)) {
      settingOrGroup.ResetAndRemove()
    }
    const removedClear = new URL(window.location.href)
    removedClear.searchParams.delete(clearSettingsParam)
    window.location.replace(removedClear)
  })
}

const usageStatistics = window.usageStatistics = {}
function logUse(identifier, location = null) {
  if (!location) {
    location = new Error().stack?.split('\n', 3)[2]?.trim()
  }
  const name = `${identifier}:${location}`
  if (!(name in usageStatistics)) {
    usageStatistics[name] = 0
  }
  usageStatistics[name] += 1
}

/**
 * The default tag to include the setting or group with all settings and groups.
 */
const IncludeAllSettingsTag = 'IncludeAllSettings'

/**
 * The default tags inherited by all settings and groups unless overridden.
 */
const defaultTagsList = [IncludeAllSettingsTag]

/**
 * The default cache policies for loading and saving settings.
 * @type {cachePolicy}
 */
const defaultCachePolicy = {
  load: 'initial',
  save: 'explicit',
  stale: 'allchanges'
}

//#region Type definitions
/**
 * Cache policies for loading and saving settings.
 * @typedef cachePolicy
 * @property {'always'|'initial'} load Load policy can be 'always' to load every time the value is requested or
 *    'initial' to load only on the first read.
 * @property {'always'|'stale'|'explicit'} save Save policy can be 'always' to save on every value update, 'stale' to
 *    save on every value update if the value has changed, or 'explicit' to save only when `.Save()` is called.
 * @property {'allchanges'|'exceptrestore'} stale Staleness policy to treat all changes as stale or to treat changes
 *    that restore the original value as not stale. By default, this should be 'allchanges' to avoid retaining
 *    references to old objects.
 */

/**
 * Default values when creating a setting or group to be used when not overridden in the entry's configuration.
 * @typedef defaultCreateFromConfiguration
 * @property {string|SettingStore|null} defaultStore The default store in which settings will be saved. This will resolve to the Void
 *    store if not specified by default.
 * @property {cachePolicy?} defaultCachePolicy The default cache policy. This will resolve to the value of
 *    `defaultCachePolicy` by default.
 * @property {Array<string>} defaultTags The default tags to apply. This will resolve to defaultTagsList by default.
 */

/**
 * @typedef _groupEntryConfiguration GroupEntry configuration
 * @property {string?} description The optional description of the setting or group.
 * @property {number?} order The optional order of the setting or group. By default, order will be FIFO order.
 * @property {string|SettingStore|null} store The store in which the setting, or the default for settings in the case of a group, will
 *     be stored. This will be inherited by default.
 * @property {string?} displayName The optional readable name of the setting or group to show in UI. By default, the
 *     raw setting or group key will be used.
 * @property {cachePolicy?} cachePolicy The cache policy for the setting or the default for settings in the case of a
 *     group. This will resolve to the value of `defaultCachePolicy` by default.
 * @property {string[]?} tags The tags to apply to the setting or group. By default, this will assign the value of
 *     `defaultTagsList`.
 * 
 * @typedef {_groupEntryConfiguration & Object<string, any>} groupEntryConfiguration GroupEntry configuration
 */
// * @property {Object<string,any>} additionalConfiguration Optional additional configuration properties for the setting or group.

/**
 * @typedef _groupConfiguration Group configuration
 * @property {Object<string,groupConfiguration|settingConfiguration>} settings The setting or group members of the group.
 * 
 * @typedef {groupEntryConfiguration & _groupConfiguration} groupConfiguration Group configuration
 */

/**
 * @typedef _settingConfiguration Setting configuration
 * @property {any?} value The optional default value for the setting.
 * @property {string?} displayUnits The optional units text for the value when displayed. By default, this is null or
 *    an empty string.
 * @property {string?} valueEditor The optional value editor describing how an editor UI should be built for the
 *    setting. By default, this is null and should be informed by the `type` property.
 * @property {string} type The setting type. This can be null if instantiating a setting directly; however, this cannot
 *    be included in a general configuration if this is not defined.
 * 
 * @typedef {groupEntryConfiguration & _settingConfiguration} settingConfiguration Setting configuration
 */

/**
 * @typedef _numberSettingConfiguration Number setting configuration
 * @property {number} min Minimum permitted value. Unenforced.
 * @property {number} max Maximum permitted value. Unenforced.
 * @property {number} step Step size for editors.
 * 
 * @typedef {settingConfiguration & _numberSettingConfiguration} numberSettingConfiguration Number setting configuration
 */

/**
 * @typedef {null|string|number} _settingOptionValue Option.
 * 
 * @typedef _settingOptionComplexValue Option with metadata.
 * @property {string?} displayValue An optional readable display value.
 * @property {_settingOptionValue} value The value of the option.
 * @property {string?} description An optional description of the option.
 * @property {boolean?} preventRemove True to prevent removal of an option from a dynamic options list; otherwise, false. Unenforced. Default: false.
 * @property {number?} order An optional ascending priority order to display the options. Default: `Number.MAX_VALUE`.
 * @property {boolean?} disabled True if the setting should be treated as disabled; otherwise, false. Unenforced. Default: false.
 * 
 * @typedef {_settingOptionValue | _settingOptionComplexValue} SettingOptionValue A setting option
 *    that is either a simple value or a value with additional metadata.
 */

/**
 * @typedef _saveAndLoadOptions Store options.
 * @property {boolean} force True to tell the store to force the save or load operation; otherwise, false to allow the store
 *    to save or load as it would normally. For save operations, this may load from the store if the value is not
 *    stale but has not been loaded. For a more complete, destructive "force" save, use "forceRaw".
 * 
 * @typedef _saveOptions Store save options.
 * @property {boolean} forceRaw True to save the current state, whether loaded or not. Note: this option can be
 *    destructive if the setting has not yet been loaded as this option saves the current state of the setting
 *    regardless of what already exists in the store.
 * 
 * @typedef {_saveAndLoadOptions & _saveOptions & Object<string,any>} saveOptions Store save options.
 * @typedef {_saveAndLoadOptions & Object<string,any>} loadOptions Store load options.
 */

/**
 * @typedef {Object<string,any>} createValueEditorOptions Value editor instantiation options.
 */
//#endregion Type definitions

//#region Error classes
/**
 * An error indicating a setting or group was specified incorrectly and could not be parsed.
 */
export class SettingOrGroupTypeDefinitionError extends Error { }

/**
 * An error aggregating all errors that occurred while importing settings from a given configuration. This error is
 * considered non-critical since imports are not atomic and can result in partial imports.
 */
export class NonCriticalImportError extends Error {
  /**
   * @param {string?} message A message summarizing the error.
   * @param {*} context Additional data describing this error.
   */
  constructor(message, context) {
    super(message)
    this.ErrorContext = context
  }
}
//#endregion Error classes

/**
 * The base class for both groups and settings. Settings and groups will inherit parent group properties unless
 * overridden.
 */
class GroupEntry {
  /**
   * Deterministically creates a setting or group from the given configuration.
   * @param {string} groupEntryName The key name of the setting or group.
   * @param {settingConfiguration|groupConfiguration} configuration The configuration of the setting or group. If this
   *    is a group, a `settings` property must exist.
   * @param {defaultCreateFromConfiguration} defaultConfiguration The default configuration values to use when not
   *    specified in the configuration.
   * @returns {Setting|Group} The generated setting or group.
   * @throws {SettingOrGroupTypeDefinitionError} The configuration must be an `Object` that describes the setting or
   *    group.
   */
  static CreateFromConfiguration(groupEntryName, configuration, { defaultStore = null, defaultCachePolicy = null, defaultTags = defaultTagsList }) {
    if (!(configuration instanceof Object)) {
      throw new SettingOrGroupTypeDefinitionError(`Invalid configuration specification: ${groupEntryName}: ${configuration}`)
    }
    else if ('settings' in configuration) {
      return Group.CreateFromConfiguration(groupEntryName, configuration, { defaultStore, defaultCachePolicy, defaultTags })
    }
    else {
      return Setting.CreateFromConfiguration(groupEntryName, configuration, { defaultStore, defaultCachePolicy, defaultTags })
    }
  }

  /**
   * @type {string}
   */
  #key
  /**
   * @type {string?}
   */
  #description
  /**
   * @type {number}
   */
  #order
  /**
   * @type {string|SettingStore|null}
   */
  #store
  /**
   * @type {string?}
   */
  #displayName
  /**
   * @type {cachePolicy}
   */
  #cachePolicy
  /**
   * @type {Set<string>}
   */
  #tags
  /**
   * @type {Object<string,any>}
   */
  #additionalConfiguration
  /**
   * @param {string} key The identifier of the setting or group. Keys must match the pattern:
   * ```
   *     key            : name | name '.' key
   *     name           : initialchar subsequentchar*
   *     initialchar    : ['$', '_', 'a'-'z', 'A'-'Z']
   *     subsequentchar : initialchar | ['0'-'9']
   * ```
   * @param {groupEntryConfiguration} configuration The configuration of the group entry.
   */
  constructor(key, { description = null, order = 0, store = null, displayName = null, cachePolicy = null, tags = defaultTagsList, ...additionalConfiguration } = {}) {
    // Implements a generic setting or group
    if (key == undefined) {
      throw new Error("Missing required 'key' parameter.")
    }
    this.#key = key
    this.#description = description
    this.#order = order
    this.#store = store
    this.#displayName = displayName
    this.#cachePolicy = Object.assign({ ...defaultCachePolicy }, cachePolicy)
    this.#tags = new Set(tags)

    this.#additionalConfiguration = additionalConfiguration
  }

  /**
   * Gets the name or key of the setting or group.
   */
  get Key() {
    return this.#key
  }

  /**
   * Gets the short-hand name or key of the setting or group. This will be the last portion of the key after the last
   * '.' or the whole key if no group or namespace is specified.
   */
  get ShortKey() {
    return this.#key.substring(this.#key.lastIndexOf('.') + 1)
  }

  /**
   * Gets the key of the store in which the setting is persisted.
   */
  get Store() {
    return this.#store
  }

  /**
   * Gets the caching policy for the setting or group.
   */
  get CachePolicy() {
    return this.#cachePolicy
  }

  /**
   * Gets or sets the set of tags for the setting or group.
   */
  get Tags() {
    return this.#tags
  }
  set Tags(value) {
    if (!value) {
      this.#tags.length = 0
    }
    else if (typeof value === 'string' || value instanceof String) {
      this.#tags.length = 0
      this.#tags.push(value)
    }
    else if (value instanceof Set || Array.isArray(value)) {
      this.#tags = new Set(value)
    }
    else {
      throw TypeError(`Tags can only be set with a Set of strings, an array of strings, or a single string: ${value}`)
    }
  }

  /**
   * Gets or sets additional configuration parameters for the setting or group.
   */
  get CustomConfiguration() {
    return this.#additionalConfiguration
  }
  set CustomConfiguration(value) {
    this.#additionalConfiguration = value
  }

  /**
   * Gets or sets the description of the setting or group.
   */
  get Description() {
    return this.#description
  }
  set Description(value) {
    this.#description = value
  }

  /**
   * Gets or sets the order priority of the setting or group with lower values being higher priority. It's up to the
   * consumer to resolve conflicting order values, but it's recommended to sort by `DisplayName` alphabetically to set
   * the initial order, followed by the `Order` property in ascending order with the default `Order` value being
   * equivalent to `Number.MAX_VALUE`.
   */
  get Order() {
    return this.#order
  }
  set Order(value) {
    this.#order = value
  }

  /**
   * Gets or sets the readable name of the setting or group.
   */
  get DisplayName() {
    return this.#displayName ?? this.#key
  }
  set DisplayName(value) {
    this.#displayName = value
  }

  /**
   * Persists the setting or recursively persists the settings in a group to the setting stores.
   * @param {saveOptions} options Options to pass to the store.
   */
  Save({ force, ...options } = {}) {
    force, options
  }

  /**
   * Recursively restores setting values from the setting store.
   * @param {loadOptions} options Options to pass to the store.
   * @returns Void if a Group or the loaded value if a Setting. The value is also cached and can be retrieved from the `Value` property.
   */
  Load({ force, ...options } = {}) {
    force, options
  }

  /**
   * A convenience method to generate a unique identifier that can be used as an element or anchor id. If the id needs to be consistent across refreshes, set 'unique' to 'false'.
   * @param {bool} unique True to generate a unique id for every call; otherwise, false to generate the same id for every call. Default: false.
   * @returns {string} The generated id.
   */
  GetAnchorKey(unique = true) {
    return `${this instanceof Group ? 'group' : 'setting'}-${this.Key.replace(/[^-a-zA-Z0-9]/g, '-').toLowerCase()}${unique ? '-' + Math.random().toString(16).substring(2, 8).padStart(6, '0') : ''}`
  }

  /**
   * Gets the setting store instance resolved from the current `Store` property value.
   * @returns {SettingStore} The resolved store instance.
   */
  GetStore() {
    if (this.Store instanceof SettingStore) {
      // Short-circuit the lookup if we're referencing a store instance.
      return this.Store
    }
    const foundStore = SettingStore.GetStoreInstance(this.Store)
    if (!foundStore) {
      // No store was specified so we'll use a placeholder
      console.warn(`No specific setting store was declared for '${this.Key}'. Using VoidStore.`)
      return SettingStore.VoidStoreInstance
    }
    return foundStore
  }

  /**
   * 
   * @param {object} options 
   * @param {boolean} options.grouped 
   * @param {boolean} options.includeDefaults 
   * @returns {exportedSettingsGrouped}
   */
  toJSON(options = { grouped: false, includeDefaults: false }) {
    logUse('GroupEntry.toJSON')
    if (this instanceof Group) {
      logUse('GroupEntry.toJSON.group')
      let result = {}
      let iterable = options.grouped ? this.EnumerateChildren() : this.Enumerate()
      for (const value of iterable) {
        if (!options.grouped && value instanceof Group) {
          continue
        }
        const childValue = value.toJSON(options)
        if (childValue != undefined && (!(childValue instanceof Object) || Object.keys(childValue).length != 0)) {
          result[options.grouped ? value.ShortKey : value.Key] = childValue
        }
      }
      return result
    }
    else {
      logUse('GroupEntry.toJSON.notgroup')
      if (this instanceof Setting && (options.includeDefaults || this.Value != this.DefaultValue)) {
        return JSON.stringify(this.Value, Stringifier.Replacer)
      }
    }
  }
}

/**
 * A representation of a setting group or namespace that can contain one or more settings or groups.
 */
export class Group extends GroupEntry {
  /**
   * Creates a Group from the given configuration.
   * @param {string} groupName The key name of the group.
   * @param {groupConfiguration} configuration The configuration of the group.
   * @param {defaultCreateFromConfiguration} defaultConfiguration The default configuration values to use when not specified in the configuration.
   * @returns {Group} The generated group.
   */
  static CreateFromConfiguration(groupName, configuration, { defaultStore = null, defaultCachePolicy = null, defaultTags = defaultTagsList }) {
    if (!configuration["store"]) {
      configuration["store"] = defaultStore
    }

    if (!("cachePolicy" in configuration) && defaultCachePolicy) {
      configuration["cachePolicy"] = defaultCachePolicy
    }

    if (!("tags" in configuration)) {
      configuration["tags"] = defaultTags
    }

    const newGroup = new Group(groupName, configuration)

    const settings = configuration['settings'] || {}
    for (let [key, entry] of Object.entries(settings)) {
      let newKey = groupName ? `${groupName}.${key}` : key
      try {
        let newSettingOrGroup = GroupEntry.CreateFromConfiguration(newKey, entry, { defaultStore: newGroup.Store, defaultCachePolicy: newGroup.CachePolicy, defaultTags: newGroup.Tags })
        newGroup.Add(newSettingOrGroup)
      }
      catch (e) {
        // Ignore type errors if the key is a permitted key
        if (!(e instanceof SettingOrGroupTypeDefinitionError) || ['$schema'].indexOf(newKey) < 0) {
          throw e
        }
      }
    }

    return newGroup
  }

  /**
   * @type {Group|Setting}
   */
  #children = {}

  /**
   * @param {string} key The identifier of the group. Keys must match the pattern:
   * ```
   *     key            : name | name '.' key
   *     name           : initialchar subsequentchar*
   *     initialchar    : ['$', '_', 'a'-'z', 'A'-'Z']
   *     subsequentchar : initialchar | ['0'-'9']
   * ```
   * @param {groupConfiguration} configuration The configuration of the group.
   */
  constructor(key, { ...configuration }) {
    super(key, configuration)
  }

  /**
   * Just like `GetFull(key)`, but uses the relative path instead of the absolute path.
   * @param {string} key The relative key path. If this group's key is "a.b" and the relative target key is "c.d",
   *                     the absolute path is "a.b.c.d".
   * @returns {Group|Setting} The resolved Group or Setting.
   */
  Get(key) {
    const fullKey = this.Key ? `${this.Key}.${key}` : key
    return this.GetFull(fullKey)
  }

  /**
   * Gets the Group or Setting with the given absolute key.
   * @param {string} key The absolute key path. If this group's key is "a.b" and the relative target key is "c.d",
   *                     the absolute path is "a.b.c.d".
   * @returns {Group|Setting} The resolved Group or Setting.
   */
  GetFull(key) {
    const { nextKey } = this.#ParseNextKey(key)
    const nextEntry = this.#children[nextKey]
    if (nextEntry && nextEntry instanceof Group && nextEntry.Key !== key) {
      return nextEntry.GetFull(key)
    }
    else {
      return nextEntry
    }
  }

  #ParseNextKey(key) {
    let currentKey = this.Key
    if (currentKey) {
      currentKey += '.'
    }

    if (!key || !key.startsWith(currentKey)) {
      return {}
    }

    const splitKey = key.substring(currentKey.length).split('.')
    return {
      nextKey: splitKey[0],
      isLeaf: splitKey.length == 1
    }
  }

  /**
   * Adds the setting or group instance to the group's children.
   * @param {Setting|Group} settingOrGroup 
   */
  Add(settingOrGroup) {
    const childKey = this.#ParseNextKey(settingOrGroup.Key)
    if (!childKey.isLeaf && !(childKey.nextKey in this.#children)) {
      throw Error(`Entry '${settingOrGroup.Key}' is in a group that has not yet been defined: ${childKey.nextKey}`)
    }
    this.#children[childKey.nextKey] = settingOrGroup
  }

  /**
   * Recursively persists the settings to the setting stores.
   * @param {saveOptions} options Options to pass to the store.
   */
  Save({ force = false, ...options } = {}) {
    for (let child of Object.values(this.#children)) {
      child.Save({ force, ...options })
    }
  }

  /**
   * Recursively restore each setting's value from the setting store. This will overwrite any stale values.
   * @param {loadOptions} options Options to pass to the store.
   */
  Load({ force = false, ...options } = {}) {
    for (let child of Object.values(this.#children)) {
      child.Load({ force, ...options })
    }
  }

  /**
   * Enumerates the descendants of this group.
   * @param {bool} settingsOnly True to only include settings; otherwise, groups and settings will be enumerated.
   *    Default: false.
   * @returns {Iterable<Group|Setting>} An enumeration of the descendant groups and settings.
   */
  * Enumerate(settingsOnly = false) {
    for (let child of Object.values(this.#children)) {
      if (!settingsOnly || child instanceof Setting) {
        yield child
      }
      if (child instanceof Group) {
        for (let descendant of child.Enumerate(settingsOnly)) {
          yield descendant
        }
      }
    }
  }

  /**
   * Enumerates the children of this group.
   * @param {bool} settingsOnly True to only include settings; otherwise, groups and settings will be enumerated.
   *    Default: false.
   * @returns {Iterable<Group|Setting>} An enumeration of the child groups and settings.
   */
  * EnumerateChildren(settingsOnly = false) {
    for (let child of Object.values(this.#children)) {
      if (!settingsOnly || child instanceof Setting) {
        yield child
      }
    }
  }

  [Symbol.iterator]() {
    return this.Enumerate()
  }

  /**
   * Exports the settings to a JSON object of setting keys to stringified values. This object can be safely stringified.
   * @param {Object} options Options for exporting.
   * @param {boolean} options.grouped True to nest settings into child objects for each group or false to export a flat
   *    object of keys to values. Deep JSON trees can sometimes be helpful or save space, but can also have the
   *    opposite effect. Default: false.
   * @param {boolean} options.includeDefaults True to include values that are equivalent to their defaults or false to
   *    exclude values in their default states. Default: false.
   * @returns {Object<string,string|Object<string,string|{}>>} Either an object with all properties being strings if
   *    `includeDefaults` is false; otherwise, an object with nested objects where leaves are all strings.
   */
  toJSON(options = { grouped: false, includeDefaults: false }) {
    return super.toJSON(options)
  }
}

/**
 * A representation of a setting.
 */
export class Setting extends GroupEntry {
  /**
   * Dictionary of registered setting type names to constructors.
   * @type {Object.<string, new(keyName, settingConfiguration)=>Setting>}
   */
  static Types = {}

  /**
   * Registers a setting type constructor. Existing key names will be silently overwritten. Constructors or classes
   * should expect to be instantiated with the following arguments in order:
   * * The full key string of the setting.
   * * The configuration object for the setting.
   * ```
   * @param {new(keyName, settingConfiguration)=>Setting} settingType The class or constructor of a setting class.
   * @param {string?} keyName The optional identifier for the constructor. If not specified, the constructor name will
   *    be used.
   */
  static RegisterType(settingType, keyName) {
    if (settingType && (settingType == Setting || settingType.prototype instanceof Setting)) {
      if (!keyName) {
        keyName = settingType.name
      }
      Setting.Types[keyName] = settingType
    }
  }

  /**
   * Unregisters a setting type constructor.
   * @param {string|class<Setting>} settingTypeOrKeyName The class, constructor, or identifier to unregister.
   */
  static UnregisterType(settingTypeOrKeyName) {
    if (!(settingTypeOrKeyName instanceof String)) {
      settingTypeOrKeyName = settingTypeOrKeyName.name
    }
    delete Setting.Types[settingTypeOrKeyName]
  }

  /**
   * Gets the setting class or constructor that can be instantiated to create a new setting.
   * @param {string?} keyName The identifier of the constructor. If not registered, the generic setting class will be
   *    used. Unless null, a warning will be logged if not registered.
   * @returns {new(keyName, settingConfiguration)=>Setting} The class or constructor of a setting class.
   */
  static GetType(keyName) {
    if (keyName in Setting.Types) {
      return Setting.Types[keyName]
    }
    if (keyName) {
      console.warn(`Setting type '${keyName}' has not been registered. Using generic setting.`)
    }
    return Setting
  }

  /**
   * Creates a Setting from the given configuration.
   * @param {string} settingName The key name of the setting.
   * @param {settingConfiguration} configuration The configuration of the setting.
   * @param {defaultCreateFromConfiguration} defaultConfiguration The default configuration values to use when not specified in the configuration.
   * @returns {Setting} The generated Setting.
   */
  static CreateFromConfiguration(settingName, configuration, { defaultStore = null, defaultCachePolicy = null, defaultTags = defaultTagsList }) {
    if (!("type" in configuration)) {
      throw new Error("Configuration must define a 'type' field with the setting type name.")
    }

    if (!configuration["store"]) {
      configuration["store"] = defaultStore
    }

    if (!("cachePolicy" in configuration) && defaultCachePolicy) {
      configuration["cachePolicy"] = defaultCachePolicy
    }

    if (!("tags" in configuration)) {
      configuration["tags"] = defaultTags
    }

    const type = Setting.GetType(configuration["type"])
    return new type(settingName, configuration)
  }

  #loaded = false
  #stale = false
  #staleCache
  #eventValueChange
  #value
  #defaultValue
  /** @type {string?} */
  #type
  /** @type {string?} */
  #valueEditor
  /** @type {string} */
  #storeKey

  /**
   * @type {string}
   */
  #displayUnits

  /**
   * @param {string} key The identifier of the setting. Keys must match the pattern:
   * ```
   *     key            : name | name '.' key
   *     name           : initialchar subsequentchar*
   *     initialchar    : ['$', '_', 'a'-'z', 'A'-'Z']
   *     subsequentchar : initialchar | ['0'-'9']
   * ```
   * @param {settingConfiguration} configuration The configuration of the group entry.
   * @param {boolean?} markLoaded True to skip the initial load from the store and use the default value as the current
   *    value; otherwise, false. Default: false.
   */
  constructor(key, { value, displayUnits = '', valueEditor = null, type = null, storeKey = null, ...configuration }, markLoaded) {
    super(key, configuration)

    if (value == undefined) {
      // Normalize undefined
      value = null
    }

    this.#value = value
    this.#defaultValue = value
    this.#loaded = markLoaded == true
    this.#stale = false
    this.#displayUnits = displayUnits
    this.#type = type
    this.#valueEditor = valueEditor

    this.#storeKey = storeKey ?? key

    this.#eventValueChange = pubsub()
  }

  /**
   * Persists the setting value to the setting store.
   * @param {saveOptions} options Options to pass to the store.
   */
  Save({ force = false, forceRaw = false, ...options } = {}) {
    if (this.Stale || force || forceRaw) {
      if (force && !this.#loaded && !this.Stale) {
        // We're forcing, but not rigorously so it's the equivalent of save the current value if stale, the current
        // stored value if not stale and previously saved, or the default value.
        this.#LoadInternal({ force })
      }
      const stringifiedValue = JSON.stringify(this.#value, Stringifier.Replacer)
      this.GetStore().Save(this.StoreKey, stringifiedValue, options)
      this.#stale = false
      this.#loaded = true
      if (this.CachePolicy.stale === 'exceptrestore') {
        this.#staleCache = this.#value
      }
    }
  }

  /**
   * Restores the setting value from the setting store.
   * @param {loadOptions} options Options to pass to the store.
   * @returns The loaded value. The value is also cached and can be retrieved from the `Value` property.
   */
  Load({ force = false, ...options } = {}) {
    const oldValue = this.#value
    this.#LoadInternal({ force, ...options })
    if (oldValue != this.#value) {
      this.#eventValueChange.pub(this)
    }
    return this.#value
  }

  #LoadInternal({ force = false, ...options } = {}) {
    const stringifiedValue = this.GetStore().Load(this.StoreKey, options)
    if (stringifiedValue || force) {
      this.#value = JSON.parse(stringifiedValue, Stringifier.Reviver)
    }
    this.#stale = false
    this.#loaded = true
    if (this.CachePolicy.stale === 'exceptrestore') {
      this.#staleCache = this.#value
    }
  }

  /**
   * Reset and remove the value from the store. Reset the value so any cached values are up to date. Remove the value
   * from the store after resetting.
   * @param {saveOptions} options Advanced options used by the store when SettingStore.Remove() is called.
   * @returns The default setting value.
   */
  ResetAndRemove(options = {}) {
    const oldValue = this.#value
    this.Value = this.DefaultValue
    this.GetStore().Remove(this.StoreKey, options)
    return oldValue
  }

  /**
   * Gets the load state of the setting. True if the setting value has been read from the store; otherwise, false. If
   * the setting has been changed, but was previously loaded, this will still return `true`, but the `Stale` property
   * may return `false`.
   */
  get Loaded() {
    return this.#loaded
  }

  /**
   * Gets the staleness state of the setting. True if the setting value has changed, the value is an object instance,
   * or the value is an array instance; otherwise, false. Arrays and objects are always considered stale as they are
   * reference types whose members are not observed for changes.
   */
  get Stale() {
    return this.#stale && (this.CachePolicy.stale !== 'exceptrestore' || this.#value !== this.#staleCache) || this.#value instanceof Object || this.#value instanceof Array
  }

  /**
   * Gets or sets the current value of the setting. When getting, if the value has not been previously loaded or the
   * caching policy for loading is set to 'always', the value will be loaded from the store. When setting, if the
   * caching policy for saving is set to 'always' or the policy is set to 'stale' and the `Stale` property is `true`,
   * the current value will be persisted to the store.
   */
  get Value() {
    // Note: Load policy 'always' is problematic when reading from the store due to risk of recursion in OnValueChange
    // consumers so we call #LoadInternal() instead of Load() and skip the pub-sub callback. Depending on the store, it
    // may be a precondition that changes outside of the API are ignored, making 'always' in the getter unnecessary.
    if (this.CachePolicy.load === 'always' || !this.#loaded) {
      this.#LoadInternal()
    }
    return this.#value
  }
  set Value(value) {
    if (this.#value != value) {
      this.#value = value
      this.#stale = true
      if (this.CachePolicy.save === 'always' || (this.CachePolicy.save === 'stale' && this.Stale)) {
        this.Save()
      }
      this.#eventValueChange.pub(this)
    }
  }

  /**
   * Gets or sets the default value for the setting.
   */
  get DefaultValue() {
    return this.#defaultValue
  }
  set DefaultValue(value) {
    this.#defaultValue = value
  }

  /**
   * Gets or sets the display units for the setting.
   */
  get DisplayUnits() {
    return this.#displayUnits
  }
  set DisplayUnits(units) {
    this.#displayUnits = units
  }

  /**
   * Gets or sets value editor describing how an editor UI should be built for the setting. By default, this is null
   * and should be informed by the `type` property in the initial configuration.
   */
  get ValueEditor() {
    return this.#valueEditor ?? this.#type
  }
  set ValueEditor(name) {
    this.#valueEditor = name
  }

  /**
   * Gets or sets the key used when persisiting to the associated store. Keys must be compatible with the associated
   * store's policies for keys. Default: The 'Key' property of this setting is used.
   */
  get StoreKey() { return this.#storeKey ?? this.Key }
  set StoreKey(key) { this.#storeKey = key }

  /**
   * Instantiates the default value editor as specified by the `ValueEditor` property.
   * @param {createValueEditorOptions} options Options to pass to `SettingValueEditorFactory.CreateValueEditor`.
   * @returns An instantiated value editor element and other properties that can be displayed for a user.
   */
  CreateValueEditor(options = {}) {
    return SettingValueEditorFactory.GetFactoryInstance(this.ValueEditor).CreateValueEditor(this, options)
  }

  /**
   * Subscribes a callback to be called whenever the value is changed. For reference values like objects and arrays,
   * changes are only observed when the value is replaced and not when properties or contents of the value are updated.
   * @param {(setting: Setting) => void} callback A function to call whenever the setting value changes.
   * @returns An unsubscribe or de-registration callback that can be called to stop listening to changes.
   */
  OnValueChange(callback) {
    return this.#eventValueChange.sub(callback)
  }

  /**
   * Gets a JSON representation of the setting. This will include the states of all settings, including default values.
   * @returns An object that can be safely converted to a JSON string. The result can be safely exported or imported.
   */
  toJSON() {
    logUse('Setting.toJSON')
    return Stringifier.Replacer(null, this.Value)
  }
}
Setting.RegisterType(Setting, "hidden")

/**
 * A string setting.
 */
class StringSetting extends Setting {
  #minLength
  #maxLength
  #pattern
  #options
  #strictOptions
  #placeholder

  /**
   * @typedef _stringSettingConfiguration
   * @property {number} minLength
   * @property {number} maxLength
   * @property {string} pattern
   * @property {Array<SettingOptionValue>?} options The ordered array of
   *    available options. If set at runtime, this can be null or empty.
   * @property {boolean} strictOptions
   * 
   * @param {string} key 
   * @param {settingConfiguration & _stringSettingConfiguration} configuration 
   */
  constructor(key, { minLength, maxLength, pattern, options = [], strictOptions = false, placeholder, ...configuration }) {
    super(key, configuration)

    this.#minLength = minLength
    this.#maxLength = maxLength
    this.#pattern = pattern
    this.#options = options
    this.#strictOptions = strictOptions
    this.#placeholder = placeholder
  }

  get MinLength() { return this.#minLength }
  set MinLength(value) { this.#minLength = value }

  get MaxLength() { return this.#maxLength }
  set MaxLength(value) { this.#maxLength = value }

  get Pattern() { return this.#pattern }
  set Pattern(value) { this.#pattern = value }

  /**
   * Gets or sets the ordered array of options. Entries can be one of the following:
   * * `null`
   * * `string`
   * * `Object` with a `value` property that is one of the types: `null`, `string`.
   */
  get Options() { return this.#options }
  set Options(value) { this.#options = value }

  /**
   * Gets or sets whether the Value property must match a value listed in Options if Options is not empty when true;
   * otherwise, false to allow any value, even if it doesn't match any options. Pattern and other constraints must
   * still validate and do not consider this property.
   */
  get StrictOptions() { return this.#strictOptions }
  set StrictOptions(value) { this.#strictOptions = value }

  /**
   * Gets or sets placeholder text for a value editor when neither a default value nor a user-entered value have been
   * set.
   */
  get Placeholder() { return this.#placeholder }
  set Placeholder(value) { this.#placeholder = value }
}
Setting.RegisterType(StringSetting, "string")

/**
 * A simple boolean setting.
 */
class BoolSetting extends Setting {
  /**
   * @param {string} key 
   * @param {settingConfiguration} configuration 
   */
  constructor(key, configuration) {
    super(key, configuration)
  }

  /**
   * @type {boolean}
   */
  get Value() {
    return super.Value
  }
  set Value(value) {
    super.Value = !!value
  }
}
Setting.RegisterType(BoolSetting, "bool")

/**
 * A numerical number setting.
 */
class NumberSetting extends Setting {
  #min
  #max
  #step

  /**
   * @param {string} key 
   * @param {numberSettingConfiguration} configuration 
   */
  constructor(key, { min, max, step, ...configuration }) {
    super(key, configuration)

    this.#min = min
    this.#max = max
    this.#step = step
  }

  get Min() { return this.#min }
  set Min(value) { this.#min = value }

  get Max() { return this.#max }
  set Max(value) { this.#max = value }

  get Step() { return this.#step }
  set Step(value) { this.#step = value }
}
Setting.RegisterType(NumberSetting, "number")

/**
 * A numerical range setting.
 */
class RangeSetting extends NumberSetting {
  /**
   * @param {string} key 
   * @param {numberSettingConfiguration} configuration 
   */
  constructor(key, { min = 0, max = 100, step = 1, ...configuration }) {
    super(key, { min, max, step, ...configuration })
  }
}
Setting.RegisterType(RangeSetting, "range")

/**
 * A selection setting that optionally supports multiselect from a given set of options.
 */
class SelectSetting extends Setting {
  // TODO: Support preventRemove, order, and disabled.

  #options
  #multiselect

  // TODO: Support min/max selected items for multi-select.
  #minItems = 0
  #maxItems

  // TODO: Support editable item list.
  #canAddOrRemove = false
  #minLength = 0
  #maxLength

  /**
   * @typedef _selectSettingConfiguration Configuration.
   * @property {Array<SettingOptionValue>?} options The ordered array of
   *    available options. If set at runtime, this can be null or empty.
   * @property {boolean?} multiselect True if multiple values can be selected or false if only a single value can be selected.
   * 
   * @param {string} key The key of the setting.
   * @param {_selectSettingConfiguration & settingConfiguration} configuration Configuration.
   */
  constructor(key, { options = [], multiselect = false, ...configuration }) {
    super(key, configuration)

    this.#options = options ?? []
    this.#multiselect = multiselect
  }

  /**
   * Gets or sets the ordered array of options. Entries can be one of the following:
   * * `null`
   * * `string`
   * * `number`
   * * `Object` with a `value` property that is one of the types: `null`, `string`, `number`.
   */
  get Options() { return this.#options }
  set Options(value) { this.#options = value }

  /**
   * Gets or sets whether multiple options can be selected. If true, the `Value` property will always return an array
   * of zero or more selected option values; however, the `Value` property will return a single selected value or the
   * default value and not an array if `MultiSelect` is false.
   */
  get MultiSelect() { return this.#multiselect }
  set MultiSelect(value) { this.#multiselect = value }
}
Setting.RegisterType(SelectSetting, "select")

/**
 * @template {any} [TValue=any] The value type
 * 
 * @typedef ListViewValue
 * @property {string?} displayValue
 * @property {TValue} value
 * @property {string?} description
 * @property {boolean?} preventRemove
 * @property {number?} order
 * @property {boolean?} disabled
 * @property {boolean?} pseudoDisabled
 */

/**
 * A list-view setting where the value is a list that can be managed directly.
 */
class ListViewSetting extends Setting {
  /**
   * @type {ListViewValue[]?}
   */
  get Value() {
    return super.Value
  }
  set Value(value) {
    super.Value = value
  }

  /**
   * @type {ListViewValue[]?}
   */
  get DefaultValue() {
    return super.DefaultValue
  }
  set DefaultValue(value) {
    super.DefaultValue = value
  }
}
Setting.RegisterType(ListViewSetting, "list-view")






/**
 * @template {any} [TRawValue=any] The specific type contained in `rawValue`.
 * 
 * @typedef _rawValueInterface
 * @property {TRawValue} rawValue The raw, underlying value that is backing an element.
 * 
 * @typedef _HTMLSelectElementWithExtendedOptions
 * @property {HTMLCollectionOf<HTMLOptionElement & _rawValueInterface>} options
 * @property {HTMLCollectionOf<HTMLOptionElement & _rawValueInterface>} selectedOptions
 * 
 * @typedef {HTMLSelectElement & _HTMLSelectElementWithExtendedOptions} HTMLSelectElementWithExtendedOptions
 *    An HTMLSelectElement where the options entries can have a `rawValue` property holding the underlying value.
 * 
 * @typedef _HTMLDataListElementWithExtendedOptions
 * @property {HTMLCollectionOf<HTMLOptionElement & _rawValueInterface>} options
 * 
 * @typedef {HTMLDataListElement & _HTMLDataListElementWithExtendedOptions} HTMLDataListElementWithExtendedOptions
 *    An HTMLDataListElement where the options entries can have a `rawValue` property holding the underlying value.
 */

/**
 * @template {HTMLElement} [T=HTMLElement] The specific HTMLElement type returned by valueEditorElement.
 * 
 * @typedef settingValueEditorConfiguration Generated objects and accessors defining a value editor instance.
 * @property {T?} valueEditorElement An HTMLElement instance that can be used to change the setting value.
 * @property {Array<HTMLElement>?} supportElements Optional support elements that are required to utilize the
 *    `valueEditorElement`.
 * @property {(()=>any)?} valueGetter A getter to get the current raw value of the `valueEditorElement`.
 * @property {(()=>string)?} displayValueGetter A getter to get the readable display value of the `valueEditorElement`.
 */

/**
 * @callback _listViewSortCompareFn<TRawValue>
 * @param {TRawValue} a
 * @param {TRawValue} b
 * @returns {number}
 * 
 * @typedef _listViewSettingValueEditorConfiguration
 * @property {()=>ListViewValue[]} valueGetter A getter to get the raw values of all the entries from `valueEditorElement`.
 * @property {()=>ListViewValue[]} selectedValueGetter A getter to get the raw values of the selected entries from
 *    `valueEditorElement`.
 * @property {(values:ListViewValue[])=>void} insertValues Inserts the specified values as options into the select control.
 * @property {()=>void} refreshValues Refreshes the displayed options from their raw values. No new entries are added
 *    and no entries are removed.
 * @property {()=>ListViewValue[]} removeSelected Removes the selected entries from the control and returns the values that
 *    were backing the entries.
 * @property {()=>void} moveSelectedUp Consolidates and moves the selected entries up the list.
 * @property {()=>void} moveSelectedDown Consolidates and moves the selected entries down the list.
 * @property {(compareFn:_listViewSortCompareFn)=>void} sortOptionValues Sorts the option list with the given value
 *    comparison function. See Array.sort().
 * 
 * @typedef {settingValueEditorConfiguration<HTMLSelectElementWithExtendedOptions> & _listViewSettingValueEditorConfiguration} listViewSettingValueEditorConfiguration
 *    Generated objects and accessors defining a value editor instance.
 */

/**
 * A default factory for creating HTML controls that can edit settings.
 */
export class SettingValueEditorFactory {
  /**
   * Gets or sets the dictionary of registered factory instances.
   * @type {Object<string,SettingValueEditorFactory>}
   */
  static Factories = {}

  /**
   * Registers the given factory with the specified key name. This correlates with the `Setting.ValueEditor` property
   * for `Setting` instances.
   * @param {SettingValueEditorFactory} factoryInstance An instance of a setting value editor factory.
   * @param {string} keyName The key with which to register the factory.
   */
  static RegisterFactoryInstance(factoryInstance, keyName) {
    if (factoryInstance instanceof SettingValueEditorFactory) {
      if (!keyName) {
        keyName = Object.getPrototypeOf(factoryInstance).constructor.name
        throw new Error(`Cannot register an instance of '${keyName}' without an explicit, non-null key name.`)
      }
      SettingValueEditorFactory.Factories[keyName] = factoryInstance
    }
    else {
      throw new Error(`Parameter 'editorInstance' must be an instance of ${SettingValueEditorFactory.constructor.name} or an inheriting class. keyName: ${keyName}`)
    }
  }

  /**
   * Unregisters the factory currently registered with the given key name.
   * @param {string} keyName The key for which the factory was previously registered.
   */
  static UnregisterFactoryInstance(keyName) {
    delete SettingValueEditorFactory.Factories[keyName]
  }

  /**
   * Gets the registered factory with the given key name.
   * @param {string} keyName The key for which the factory was previously registered.
   * @returns {SettingValueEditorFactory} The registered factory instance.
   */
  static GetFactoryInstance(keyName) {
    if (!keyName || keyName === 'hidden') {
      // Special case hidden and unspecified editors
      return SettingValueEditorFactory.VoidEditor
    }
    if (keyName in SettingValueEditorFactory.Factories) {
      return SettingValueEditorFactory.Factories[keyName]
    }
    throw new Error(`Setting editor '${keyName}' has not been registered.`)
  }

  /**
   * Instantiates an HTMLElement that can be used to make changes to the given setting using the factory specified by
   * `setting.ValueEditor`.
   * @param {Setting} setting The setting for which an editor is being created.
   * @param {createValueEditorOptions} options Additonal options used by the factory to create the editor instance.
   * @returns An object with the instantiated `HTMLElement` that can be used to make changes to the setting as well as
   *    additional properties and metadata or `null` if an editor could not be created due to there being no matching
   *    factory. A factory may return an empty object or `null` for the `valueEditorElement` property if the editor
   *    should not be created for the current configuration.
   */
  static CreateValueEditorFromSetting(setting, options = {}) {
    if (!(setting instanceof Setting)) {
      throw new Error(`Setting must inherit from type ${Setting.constructor.name}. Actual: ${Object.getPrototypeOf(setting).constructor.name}`)
    }

    const instance = SettingValueEditorFactory.GetFactoryInstance(setting.ValueEditor)
    if (instance) {
      return instance.CreateValueEditor(setting, options)
    }
    else {
      return null
    }
  }

  static #voidEditor = new SettingValueEditorFactory()

  // A editor with no backing. Does not return any useful editor entities.
  /**
   * Gets an editor with no backing. `CreateValueEditor(setting)` will always return `{}`.
   */
  static get VoidEditor() {
    return this.#voidEditor
  }

  /**
   * Instantiates an HTMLElement that can be used to make changes to the given setting. Validation on
   * `setting.ValueEditor` may occur if implemented in the registered factory.
   * @template {HTMLElement} [TElement=HTMLElement]
   * @param {Setting} setting The setting for which an editor is being created.
   * @param {createValueEditorOptions} options Additonal options used by the factory to create the editor instance.
   * @returns {settingValueEditorConfiguration<TElement>?} An object with the instantiated `HTMLElement` that can be used to make
   *    changes to the setting as well as additional properties and metadata. A factory may return an empty object or
   *    `null` for the `valueEditorElement` property if the editor should not be created for the current configuration.
   */
  CreateValueEditor(setting, options = {}) {
    setting, options

    return {}
  }
}

/**
 * Value editor factory for a string.
 */
class StringSettingValueEditorFactory extends SettingValueEditorFactory {
  /**
   * @param {StringSetting} setting 
   * @param {HTMLInputElement} element 
   */
  #onChange(setting, element) {
    if (element.reportValidity()) {
      setting.Value = element.value
    }
  }

  /**
   * Instantiates the value editor.
   * @param {StringSetting} setting The setting for which the editor is being instantiated.
   * @returns {settingValueEditorConfiguration<HTMLInputElement>} The instantiated editor:
   * ```
   * {
   *   valueEditorElement : <input type='text'
   *                               id='(unique id)'
   *                               value='(setting.Value)'
   *                               title='(setting.DisplayName??setting.Key):(setting.Description)'
   *                               onchange='(v)=>setting.Value=v.value'>,
   *   valueGetter        : () => valueEditorElement.value
   * }
   * ```
   */
  CreateValueEditor(setting) {
    const valueEditorElement = document.createElement("input")
    valueEditorElement.type = "text"
    valueEditorElement.id = setting.GetAnchorKey()
    if (setting.MinLength != null) {
      valueEditorElement.minLength = setting.MinLength
      valueEditorElement.required = setting.MinLength > 0
    }
    if (setting.MaxLength != null) {
      valueEditorElement.maxLength = setting.MaxLength
      valueEditorElement.required = setting.MinLength > 0
    }
    if (setting.Pattern != null) { valueEditorElement.pattern = setting.Pattern }
    if (setting.Placeholder != null) { valueEditorElement.placeholder = setting.Placeholder }
    valueEditorElement.value = setting.Value
    valueEditorElement.addEventListener('change', this.#onChange.bind(this, setting, valueEditorElement))
    valueEditorElement.title = `${setting.DisplayName ?? setting.Key}${setting.Description ? `: ${setting.Description}` : ''}`

    /** @type {Array<HTMLElement>} */
    const supportElements = []
    /** @type {Array<SettingOptionValue>} */
    const options = setting.Options || setting.CustomConfiguration.options
    if (Array.isArray(options) && options.length > 0) {
      const datalist = document.createElement('datalist')
      datalist.append(...generateHtmlOptions(options, {
        // TODO: figure out sorting
        // sort: (vLeft, vRight) => {
        //   vLeft instanceof Object ? (undefined != vLeft['order'] ? vLeft['order'] : (vLeft['displayValue'] ?? vLeft['value'])) : v
        //   vRight instanceof Object ? (undefined != vRight['order'] ? vRight['order'] : (vRight['displayValue'] ?? vRight['value'])) : v
        //   return vLeft - vRight
        // },
        sort: false,
        textSelector: (v, _) => v instanceof Object ? (v['displayValue'] ?? v['value']) : v,
        descriptionSelector: (v, _) => v instanceof Object ? v['description'] : null,
        valueSelector: (v, _) => v instanceof Object ? v['value'] : v,
        defaultValueSelector: (v) => (v instanceof Object ? v['value'] : v) == setting.Value,
        disabledSelector: (v) => (v instanceof Object ? v['disabled'] : false) === true,
      }))
      datalist.id = `list-${valueEditorElement.id}`
      valueEditorElement.setAttribute('list', datalist.id)
      datalist.htmlFor = valueEditorElement.id

      if (setting.StrictOptions || setting.CustomConfiguration.strictOptions) {
        valueEditorElement.addEventListener("change", (_ev) => {
          if (options.findIndex((v) => (v instanceof Object ? v['value'] : v) === valueEditorElement.value) < 0) {
            valueEditorElement.setCustomValidity("Text value must match one of the suggested options. Try clearing the text box and selecting from the suggestion list.")
          }
          else {
            valueEditorElement.setCustomValidity("")
          }
        })
      }

      supportElements.push(datalist)
    }

    return {
      valueEditorElement,
      supportElements,
      valueGetter: () => valueEditorElement.value
    }
  }
}
SettingValueEditorFactory.RegisterFactoryInstance(new StringSettingValueEditorFactory(), 'string')

/**
 * Value editor factory for a number.
 */
class NumberSettingValueEditorFactory extends SettingValueEditorFactory {
  /**
   * @param {Setting} setting 
   * @param {HTMLInputElement} element 
   */
  #onChange(setting, element) {
    if (element.reportValidity()) {
      setting.Value = element.valueAsNumber
    }
  }

  /**
   * Instantiates the value editor.
   * @param {NumberSetting} setting The setting for which the editor is being instantiated.
   * @returns {settingValueEditorConfiguration<HTMLInputElement>} The instantiated editor:
   * ```
   * {
   *   valueEditorElement : <input type='number'
   *                               id='(unique id)'
   *                               value='(setting.Value)'
   *                               min='(setting.Min)'
   *                               max='(setting.Max)'
   *                               step='(setting.Step)'
   *                               title='(setting.DisplayName??setting.Key):(setting.Description)'
   *                               onchange='(v)=>setting.Value=v.value'>,
   *   valueGetter        : () => valueEditorElement.value
   * }
   * ```
   */
  CreateValueEditor(setting) {
    const valueEditorElement = document.createElement("input")
    valueEditorElement.type = "number"
    valueEditorElement.id = setting.GetAnchorKey()
    if (setting.Min != null) { valueEditorElement.min = setting.Min }
    if (setting.Max != null) { valueEditorElement.max = setting.Max }
    if (setting.Step != null) { valueEditorElement.step = setting.Step }
    valueEditorElement.valueAsNumber = setting.Value
    valueEditorElement.addEventListener('change', this.#onChange.bind(this, setting, valueEditorElement))
    valueEditorElement.title = `${setting.DisplayName ?? setting.Key}${setting.Description ? `: ${setting.Description}` : ''}`

    return {
      valueEditorElement,
      valueGetter: () => valueEditorElement.valueAsNumber
    }
  }
}
SettingValueEditorFactory.RegisterFactoryInstance(new NumberSettingValueEditorFactory(), 'number')

/**
 * Value editor factory for a boolean.
 */
class BoolSettingValueEditorFactory extends SettingValueEditorFactory {
  /**
   * @param {BoolSetting} setting 
   * @param {HTMLInputElement} element 
   */
  #onChange(setting, element) {
    setting.Value = element.checked
  }

  /**
   * Instantiates the value editor.
   * @param {BoolSetting} setting The setting for which the editor is being instantiated.
   * @returns {settingValueEditorConfiguration<HTMLInputElement>} The instantiated editor:
   * ```
   * {
   *   valueEditorElement : <input type='checkbox'
   *                               id='(unique id)'
   *                               checked='(setting.Value)'
   *                               title='(setting.DisplayName??setting.Key):(setting.Description)'
   *                               onchange='(v)=>setting.Value=v.checked'>,
   *   valueGetter        : () => valueEditorElement.checked
   * }
   * ```
   */
  CreateValueEditor(setting) {
    const valueEditorElement = document.createElement("input")
    valueEditorElement.type = "checkbox"
    valueEditorElement.id = setting.GetAnchorKey()
    valueEditorElement.checked = setting.Value
    valueEditorElement.addEventListener('change', this.#onChange.bind(this, setting, valueEditorElement))
    valueEditorElement.title = `${setting.DisplayName ?? setting.Key}${setting.Description ? `: ${setting.Description}` : ''}`

    return {
      valueEditorElement,
      valueGetter: () => valueEditorElement.checked
    }
  }
}
SettingValueEditorFactory.RegisterFactoryInstance(new BoolSettingValueEditorFactory(), 'bool')

/**
 * Value editor factory for a numeric range.
 */
class RangeSettingValueEditorFactory extends SettingValueEditorFactory {
  /**
   * @param {RangeSetting} setting 
   * @param {HTMLInputElement} element 
   */
  #onChange(setting, element) {
    setting.Value = element.valueAsNumber
  }

  /**
   * Instantiates the value editor.
   * @param {RangeSetting} setting The setting for which the editor is being instantiated.
   * @returns {settingValueEditorConfiguration<HTMLInputElement>} The instantiated editor:
   * ```
   * {
   *   valueEditorElement : <input type='range'
   *                               id='(unique id)'
   *                               min='(setting.Min)'
   *                               max='(setting.Max)'
   *                               step='(setting.Step)'
   *                               value='(setting.Value)'
   *                               title='(setting.DisplayName ?? setting.Description)'
   *                               onchange='(v)=>setting.Value=v.valueAsNumber'>,
   *   valueGetter        : () => valueEditorElement.valueAsNumber
   * }
   * ```
   */
  CreateValueEditor(setting) {
    const valueEditorElement = document.createElement("input")
    valueEditorElement.type = "range"
    valueEditorElement.id = setting.GetAnchorKey()
    valueEditorElement.min = setting.Min
    valueEditorElement.max = setting.Max
    valueEditorElement.step = setting.Step
    valueEditorElement.value = setting.Value
    valueEditorElement.addEventListener('change', this.#onChange.bind(this, setting, valueEditorElement))
    valueEditorElement.title = `${setting.DisplayName ?? setting.Key}${setting.Description ? `: ${setting.Description}` : ''}`

    return {
      valueEditorElement,
      valueGetter: () => valueEditorElement.valueAsNumber
    }
  }
}
SettingValueEditorFactory.RegisterFactoryInstance(new RangeSettingValueEditorFactory(), 'range')

/**
 * Value editor factory for a drop-down string selector or a multi-select string panel.
 */
class SelectSettingValueEditorFactory extends SettingValueEditorFactory {
  /**
   * @param {SelectSetting} setting
   * @param {HTMLSelectElement} element 
   */
  #getValue(setting, element) {
    const selectedValues = [...element.selectedOptions].map((valueElement) => this.#getSingleValue(valueElement.rawValue))
    return setting.MultiSelect ? selectedValues : selectedValues[0]
  }

  /**
   * 
   * @param {SettingOptionValue} optionValue 
   */
  #getSingleValue(optionValue) {
    return optionValue instanceof Object ? optionValue['value'] : optionValue
  }

  /**
   * @param {SelectSetting} setting
   * @param {HTMLSelectElement} element 
   */
  #onChange(setting, element) {
    setting.Value = this.#getValue(setting, element)
  }

  /**
   * Instantiates the value editor.
   * @param {SelectSetting} setting The setting for which the editor is being instantiated.
   * @returns {settingValueEditorConfiguration<HTMLSelectElement>} The instantiated editor:
   * ```
   * {
   *   valueEditorElement : <select id='(unique id)'
   *                                multiple='(setting.Multiselect)'
   *                                max='(setting.Max)'
   *                                title='(setting.DisplayName ?? setting.Description)'
   *                                onchange='(v) => setting.Value = setting.MultiSelect ? v.selectedOptions : v.value'>
   *                          <option rawValue='(setting)'/>
   *                          ...
   *                        </select>,
   *   valueGetter        : () => setting.MultiSelect ? valueEditorElement.selectedOptions : valueEditorElement.value,
   *   displayValueGetter : () => setting.MultiSelect ? valueGetter().join(', ') : valueGetter()
   * }
   * ```
   */
  CreateValueEditor(setting) {
    const valueEditorElement = document.createElement("select")
    valueEditorElement.id = setting.GetAnchorKey()
    valueEditorElement.multiple = setting.MultiSelect
    valueEditorElement.addEventListener('change', this.#onChange.bind(this, setting, valueEditorElement))
    valueEditorElement.title = `${setting.DisplayName ?? setting.Key}${setting.Description ? `: ${setting.Description}` : ''}`
    valueEditorElement.append(...generateHtmlOptions(setting.Options, {
      // TODO: figure out sorting
      // sort: (vLeft, vRight) => {
      //   vLeft instanceof Object ? (undefined != vLeft['order'] ? vLeft['order'] : (vLeft['displayValue'] ?? vLeft['value'])) : v
      //   vRight instanceof Object ? (undefined != vRight['order'] ? vRight['order'] : (vRight['displayValue'] ?? vRight['value'])) : v
      //   return vLeft - vRight
      // },
      sort: false,
      textSelector: (v) => v instanceof Object ? (v['displayValue'] ?? v['value']) : v,
      descriptionSelector: (v, _) => v instanceof Object ? v['description'] : null,
      valueSelector: this.#getSingleValue,
      defaultValueSelector: (v) => setting.MultiSelect ? setting.Value != null && setting.Value.indexOf(this.#getSingleValue(v)) >= 0 : setting.Value == this.#getSingleValue(v),
      disabledSelector: (v) => (v instanceof Object ? v['disabled'] : false) === true,
    }))

    return {
      valueEditorElement,
      valueGetter: () => this.#getValue(setting, valueEditorElement),
      displayValueGetter: () => {
        const value = this.#getValue(setting, valueEditorElement)
        return value instanceof Array ? value.join(', ') : value
      }
    }
  }
}
SettingValueEditorFactory.RegisterFactoryInstance(new SelectSettingValueEditorFactory(), 'select')

/**
 * Value editor factory for select setting with discrete options represented as a range slider.
 */
class SelectRangeSettingValueEditorFactory extends SettingValueEditorFactory {
  /**
   * Instantiates the value editor.
   * @param {SelectSetting} setting The setting for which the editor is being instantiated.
   * @returns {settingValueEditorConfiguration<HTMLInputElement>} The instantiated editor:
   * ```
   * {
   *   valueEditorElement : <input type='range'
   *                               id='(unique id)'
   *                               min='0'
   *                               max='(setting.Options.length - 1)'
   *                               step='(1)'
   *                               title='(setting.DisplayName ?? setting.Description)'
   *                               onchange='(v) => setting.Value = supportElements[datalist].options[valueEditorElement.value].rawValue'
   *                               valueAsLabel='((v) => v.label ?? v.value)(supportElements[datalist].options[valueEditorElement.value])'>,
   *   supportElements    : [
   *                          <datalist id='list-(valueEditorElement.id)' htmlFor='(valueEditorElement.id)'>
   *                            <option rawValue='(setting)'/>
   *                            ...
   *                          </datalist>
   *                        ],
   *   valueGetter        : () => valueEditorElement.valueAsNumber
   *   displayValueGetter : () => valueEditorElement.valueAsLabel
   * }
   * ```
   */
  CreateValueEditor(setting) {
    if (!setting.CustomConfiguration) {
      return null
    }
    const options = setting.Options || setting.CustomConfiguration.options
    if (!options) {
      return null
    }

    /** @type {HTMLInputElement} */
    const valueEditorElement = document.createElement("input")
    valueEditorElement.type = "range"
    valueEditorElement.id = setting.GetAnchorKey()
    valueEditorElement.title = `${setting.DisplayName ?? setting.Key}${setting.Description ? `: ${setting.Description}` : ''}`
    valueEditorElement.min = 0
    valueEditorElement.max = options.length > 0 ? options.length - 1 : 0
    valueEditorElement.step = 1

    const datalist = document.createElement('datalist')
    datalist.append(...generateHtmlOptions(options, {
      // TODO: figure out sorting
      // sort: (vLeft, vRight) => {
      //   vLeft instanceof Object ? (undefined != vLeft['order'] ? vLeft['order'] : (vLeft['displayValue'] ?? vLeft['value'])) : v
      //   vRight instanceof Object ? (undefined != vRight['order'] ? vRight['order'] : (vRight['displayValue'] ?? vRight['value'])) : v
      //   return vLeft - vRight
      // },
      sort: false,
      textSelector: (v, _) => v instanceof Object ? (v['displayValue'] ?? v['value']) : v,
      descriptionSelector: (v, _) => v instanceof Object ? v['description'] : null,
      valueSelector: (_, i) => i,
      defaultValueSelector: (v) => (v instanceof Object ? v['value'] : v) == setting.Value,
      disabledSelector: (v) => (v instanceof Object ? v['disabled'] : false) === true,
    }))
    datalist.id = `list-${valueEditorElement.id}`
    valueEditorElement.setAttribute('list', datalist.id)
    datalist.htmlFor = valueEditorElement.id

    // selected property does not bubble up for <input[type='range']>
    const defaultIndex = [...datalist.options].findIndex((option) => option.selected)
    valueEditorElement.value = defaultIndex >= 0 ? defaultIndex : 0

    Object.defineProperty(valueEditorElement, "valueAsLabel", {
      get: () => {
        const option = datalist.options[valueEditorElement.value]
        return !!option.label ? option.label : option.value
      }
    })

    const onChange = function () {
      const resolved = datalist.options[valueEditorElement.value].rawValue
      setting.Value = resolved instanceof Object ? resolved['value'] : resolved
    }
    valueEditorElement.addEventListener('change', onChange)

    return {
      valueEditorElement,
      supportElements: [datalist],
      valueGetter: () => valueEditorElement.valueAsNumber,
      displayValueGetter: () => valueEditorElement.valueAsLabel
    }
  }
}
SettingValueEditorFactory.RegisterFactoryInstance(new SelectRangeSettingValueEditorFactory(), 'select-range')

/**
 * Value editor factory for a drop-down string selector or a multi-select string panel.
 */
class ListViewSettingValueEditorFactory extends SettingValueEditorFactory {
  /**
   * @param {ListViewSetting} setting
   * @param {HTMLSelectElementWithExtendedOptions<ListViewValue>} element 
   */
  #updateSettingValue(setting, element) {
    setting.Value = [...element.options].map(option => option.rawValue)
  }

  /**
   * @param {ListViewValue} v 
   * @returns {string}
   */
  #generateValues_textSelector(v) {
    return v['displayValue'] ?? (typeof v['value'] === 'string' ? v['value'] : JSON.stringify(v['value']))
  }

  /**
   * @param {ListViewValue} v 
   * @returns {string}
   */
  #generateValues_descriptionSelector(v) {
    return v['description']
  }

  /**
   * @param {ListViewValue} v 
   * @returns {bool}
   */
  #generateValues_disabledSelector(v) {
    return v['disabled'] ?? false
  }

  /**
   * @param {Array<ListViewValue>?} valueArray 
   * @param {boolean} selectAllValues 
   */
  #generateValues(valueArray, selectAllValues) {
    const optionArray = generateHtmlOptions(valueArray || [], {
      // TODO: figure out sorting
      // sort: (vLeft, vRight) => {
      //   vLeft instanceof Object ? (undefined != vLeft['order'] ? vLeft['order'] : (vLeft['displayValue'] ?? vLeft['value'])) : v
      //   vRight instanceof Object ? (undefined != vRight['order'] ? vRight['order'] : (vRight['displayValue'] ?? vRight['value'])) : v
      //   return vLeft - vRight
      // },
      sort: false,
      textSelector: (v, _i) => this.#generateValues_textSelector(v),
      descriptionSelector: (v, _i) => this.#generateValues_descriptionSelector(v),
      valueSelector: (_v, _i) => null,
      defaultValueSelector: (_i) => selectAllValues,
      disabledSelector: (v, _i) => this.#generateValues_disabledSelector(v),
    })
    return optionArray
  }

  /**
   * @param {HTMLSelectElementWithExtendedOptions<ListViewValue>} element 
   */
  #refreshExistingOptionsFromRawValues(element) {
    for (let option of element) {
      /** @type {ListViewValue} */
      let rawValue = option.rawValue
      option.innerText = this.#generateValues_textSelector(rawValue)
      let description = this.#generateValues_descriptionSelector(rawValue)
      if (description) {
        option.title = description
      }
      option.disabled = rawValue.disabled
      option.classList.toggle("pseudo-disabled", rawValue.pseudoDisabled == true)
    }
  }

  /**
   * Instantiates the value editor.
   * @param {ListViewSetting} setting The setting for which the editor is being instantiated.
   * @returns {listViewSettingValueEditorConfiguration} The instantiated editor:
   * ```
   * {
   *   valueEditorElement : <select id='(unique id)'
   *                                multiple='(setting.Multiselect)'
   *                                max='(setting.Max)'
   *                                title='(setting.DisplayName ?? setting.Description)'>
   *                          <option rawValue='(setting)'/>
   *                          ...
   *                        </select>,
   *   valueGetter        : () => valueEditorElement.options,
   *   selectedValueGetter: () => valueEditorElement.selectedOptions,
   *   displayValueGetter : () => valueGetter().join(', ')
   *   insertValues       : (values) => void,
   *   refreshValues      : () => void
   *   removeSelected     : () => rawValue[],
   *   moveSelectedUp     : () => void,
   *   moveSelectedDown   : () => void
   * }
   * ```
   */
  CreateValueEditor(setting) {
    const valueEditorElement = document.createElement("select")
    valueEditorElement.id = setting.GetAnchorKey()
    valueEditorElement.multiple = true
    valueEditorElement.title = `${setting.DisplayName ?? setting.Key}${setting.Description ? `: ${setting.Description}` : ''}`

    const options = this.#generateValues(setting.Value ?? [], /*selectAllValues*/ false)
    options.forEach(option => option.classList.toggle("pseudo-disabled", option.rawValue.pseudoDisabled == true))
    valueEditorElement.append(...options)

    return {
      valueEditorElement,
      valueGetter: () => [...valueEditorElement.options].map((valueElement) => valueElement.rawValue),
      selectedValueGetter: () => [...valueEditorElement.selectedOptions].map((valueElement) => valueElement.rawValue),
      displayValueGetter: () => {
        return [...valueEditorElement.options].map((valueElement) => valueElement.innerText).join(', ')
      },
      insertValues: (values) => {
        if (values && values.length != 0) {
          if (!Array.isArray(values)) {
            throw Error('`values` must be an array value when passed to `insertValues(values)`.')
          }
          const newEntries = this.#generateValues(values, /*selectAllValues*/ true)
          /** @type {NodeListOf<HTMLOptionElement>} */
          const currentlySelected = valueEditorElement.querySelectorAll('option:checked')
          // TODO: determine if we should ALWAYS append to the end instead of after selected.
          if (currentlySelected.length > 0) {
            // Clear the currently selected entries
            valueEditorElement.selectedIndex = -1
            // Add them after the last selected one
            currentlySelected[currentlySelected.length - 1].after(...newEntries)
          }
          else {
            // Add them at the end
            valueEditorElement.append(...newEntries)
          }
          this.#updateSettingValue(setting, valueEditorElement)
          valueEditorElement.dispatchEvent(new Event('change'))
        }
      },
      refreshValues: () => {
        this.#refreshExistingOptionsFromRawValues(valueEditorElement)
        this.#updateSettingValue(setting, valueEditorElement)
        valueEditorElement.dispatchEvent(new Event('change'))
      },
      removeSelected: () => {
        const currentlySelected = [...valueEditorElement.querySelectorAll('option:checked')]
        currentlySelected.forEach(e => e.remove())
        this.#updateSettingValue(setting, valueEditorElement)
        valueEditorElement.dispatchEvent(new Event('change'))
        return currentlySelected.map(e => e.rawValue)
      },
      moveSelectedUp: () => {
        const currentlySelected = [...valueEditorElement.querySelectorAll('option:checked')]
        if (currentlySelected.length > 0) {
          const insertBefore = currentlySelected[0].previousElementSibling
          if (insertBefore) {
            insertBefore.before(...currentlySelected)
          }
          else {
            // This should consolidate sparse entries
            valueEditorElement.prepend(...currentlySelected)
          }
          this.#updateSettingValue(setting, valueEditorElement)
          valueEditorElement.dispatchEvent(new Event('change'))
        }
      },
      moveSelectedDown: () => {
        const currentlySelected = [...valueEditorElement.querySelectorAll('option:checked')]
        if (currentlySelected.length > 0) {
          const insertAfter = currentlySelected[currentlySelected.length - 1].nextElementSibling
          if (insertAfter) {
            insertAfter.after(...currentlySelected)
          }
          else {
            // This should consolidate sparse entries
            valueEditorElement.append(...currentlySelected)
          }
          this.#updateSettingValue(setting, valueEditorElement)
          valueEditorElement.dispatchEvent(new Event('change'))
        }
      },
      sortOptionValues: (compareFn) => {
        if (typeof compareFn === 'function') {
          const unsorted = [...valueEditorElement.options]
          const sorted = unsorted.sort((left, right) => compareFn(left.rawValue, right.rawValue))
          valueEditorElement.append(...sorted)
        }
      }
    }
  }
}
SettingValueEditorFactory.RegisterFactoryInstance(new ListViewSettingValueEditorFactory(), 'list-view')




/**
 * A store accessor for loading and saving setting values.
 */
export class SettingStore {
  /**
   * Gets or sets the dictionary of registered setting store instances.
   * @type {Object<string,SettingStore>}
   */
  static Stores = {}

  /**
   * Registers the given setting store with the specified key name. This correlates with the `Setting.Store` property
   * for `Setting` instances.
   * @param {SettingStore} storeInstance The store instance being registered.
   * @param {string} keyName The identifier with which to register the setting store.
   */
  static RegisterStoreInstance(storeInstance, keyName) {
    if (storeInstance instanceof SettingStore) {
      if (!keyName) {
        keyName = Object.getPrototypeOf(storeInstance).constructor.name
        throw new Error(`Cannot register an instance of '${keyName}' without an explicit, non-null key name.`)
      }
      SettingStore.Stores[keyName] = storeInstance
    }
  }

  /**
  /**
   * Unregisters the setting store currently registered with the given key name.
   * @param {string} keyName The key for which the setting store was previously registered.
   */
  static UnregisterStoreInstance(keyName) {
    delete SettingStore.Stores[keyName]
  }

  /**
   * Gets the registered setting store with the given key name.
   * @param {string} keyName The key for which the setting store was previously registered.
   * @returns {SettingStore?} The registered setting store instance.
   */
  static GetStoreInstance(keyName) {
    if (!keyName) {
      // No store was specified so return null. It is up to the caller to replace this with the
      // `SettingStore.VoidStoreInstance` or other store.
      return null
    }
    if (keyName in SettingStore.Stores) {
      return SettingStore.Stores[keyName]
    }
    throw new Error(`Setting store '${keyName}' has not been registered.`)
  }

  static #voidStore = new SettingStore()

  /**
   * Gets a store with no backing. All Saves are lost and Loads are undefined.
   */
  static get VoidStoreInstance() {
    return this.#voidStore
  }

  /**
   * Retrieves the value associated with the given key from the store.
   * @param {string} key The identifier for the value being retrieved.
   * @param {loadOptions} options Additional arguments used by the store to load the value.
   * @returns {*} The loaded value.
   */
  Load(key, options = {}) {
    // Ignore unused template parameters
    key, options
  }

  /**
   * Persists a value to the store using the given key.
   * @param {string} key The identifier for the value being persisted.
   * @param {*} value The value being persisted
   * @param {saveOptions} options Additional arguments used by the store to save the value.
   */
  Save(key, value, options = {}) {
    // Ignore unused template parameters
    key, value, options
  }

  /**
   * Eliminates the entry associated with the given key from the store.
   * @param {string} key The identifier for the value being removed.
   * @param {saveOptions} options Additional arguments used by the store to save (remove) the value.
   */
  Remove(key, options = {}) {
    // Ignore unused template parameters
    key, options
  }
}
SettingStore.RegisterStoreInstance(SettingStore.VoidStoreInstance, "void")

/**
 * A store with which settings are stored directly in memory and backed by an Object instance.
 */
export class ObjectSettingStore extends SettingStore {
  #storage

  /**
   * @param {Object<string,any>} storage An object with optional default values used to back this setting store.
   */
  constructor(storage = {}) {
    super()
    if (!storage || !(storage instanceof Object)) {
      throw Error('Must initialize the storage with an object instance only.')
    }
    this.#storage = storage
  }

  /**
   * Gets or sets the backing object for the store.
   */
  get State() {
    return this.#storage
  }
  set State(value) {
    this.#storage = value
  }

  #getValue(key) {
    const parts = key.split('.')
    let currentValue = this.#storage
    let currentKey = parts.shift()
    while (parts.length > 0 && currentValue != null && currentKey in currentValue) {
      currentValue = currentValue[currentKey]
      currentKey = parts.shift()
    }
    if (parts.length > 0) {
      return undefined
    }
    return currentValue[currentKey]
  }

  #setValue(key, value) {
    const parts = key.split('.')
    let currentValue = this.#storage
    let currentKey = parts.shift()
    while (parts.length > 0 && currentValue != null) {
      if (!(currentKey in currentValue)) {
        currentValue[currentKey] = {}
      }
      currentValue = currentValue[currentKey]
      currentKey = parts.shift()
    }
    currentValue[currentKey] = value
  }

  Load(key) {
    return JSON.stringify(this.#getValue(key), Stringifier.Replacer)
  }

  Save(key, value) {
    this.#setValue(key, JSON.parse(value, Stringifier.Reviver))
  }

  Remove(key) {
    delete this.#storage[key]
  }
}
SettingStore.RegisterStoreInstance(new ObjectSettingStore(), "memory")

/**
 * A store with which settings are backed by a `Storage` instance.
 * @example `new StorageSettingStore(window.localStorage)`
 */
export class StorageSettingStore extends SettingStore {
  #storage

  /**
   * @param {Storage} storage A `Storage` instance used to back this setting store.
   */
  constructor(storage) {
    super()
    this.#storage = storage
  }

  Load(key) {
    return this.#storage.getItem(key)
  }

  Save(key, value) {
    this.#storage.setItem(key, value)
  }

  Remove(key) {
    this.#storage.removeItem(key)
  }
}
SettingStore.RegisterStoreInstance(new StorageSettingStore(window.localStorage), "localStorage")
SettingStore.RegisterStoreInstance(new StorageSettingStore(window.sessionStorage), "sessionStorage")

/**
 * A store with which settings are backed by the current context's cookie jar.
 */
export class CookieJarSettingStore extends SettingStore {
  #defaultMaxAge
  #defaultPartitioned
  #defaultPath
  #defaultSameSite
  #defaultSecure

  constructor(
    defaultMaxAge = null,
    defaultPartitioned = null,
    defaultPath = null,
    defaultSameSite = null,
    defaultSecure = null
  ) {
    super()
    this.#defaultMaxAge = defaultMaxAge
    this.#defaultPartitioned = defaultPartitioned
    this.#defaultPath = defaultPath
    this.#defaultSameSite = defaultSameSite
    this.#defaultSecure = defaultSecure
  }

  Load(key) {
    const splitValue = "; "
    const searchString = `${splitValue}${key}=`
    const indexOfName = document.cookie.startsWith(`${key}=`) ? -1 * splitValue.length : document.cookie.indexOf(searchString)
    if (indexOfName != -1 && indexOfName + searchString.length < document.cookie.length) {
      const valueStart = indexOfName + searchString.length
      const valueEnd = document.cookie.indexOf(";", valueStart)
      if (valueEnd < 0) {
        valueEnd = document.cookie.length
      }
      return decodeURIComponent(document.cookie.substring(valueStart, valueEnd))
    }
    return null
  }

  /**
   * @param {string} key The identifier for the value being persisted.
   * @param {*} value The value being persisted
   * @param {Object} options Additional arguments used by the store to save the value.
   * @param {number} options.maxAge The maximum age for which the value should be persisted before being automatically
   *    deleted.
   */
  Save(key, value, {
    maxAge = this.#defaultMaxAge,
    partitioned = this.#defaultPartitioned,
    path = this.#defaultPath,
    sameSite = this.#defaultSameSite,
    secure = this.#defaultSecure
  }) {
    const options = ""
    if (maxAge || maxAge === "0") { options += `; Max-Age=${maxAge}` }
    if (partitioned) { options += "; Partitioned" }
    if (path) { options += `; Path=${path}` }
    if (sameSite) { options += `; SameSite=${sameSite}` }
    if (secure) { options += `; Secure` }
    document.cookie = `${key}=${encodeURIComponent(value)}${options}`
  }

  Remove(key) {
    this.Save(key, `${key}; Max-Age=-99999999;`)
  }
}
SettingStore.RegisterStoreInstance(new CookieJarSettingStore(), "cookie")







/**
 * @template TSerializable
 * @template TSerialized
 * 
 * @callback stringifyReplacer
 * @param {string} key
 * @param {TSerializable} value
 * @return {TSerialized}
 * 
 * @callback stringifyReviver
 * @param {string} key
 * @param {TSerialized} value
 * @return {TSerializable}
 */

export class Stringifier {
  /**
   * Gets or sets the dictionary of registered stringifiers.
   * @type {Map<string,[new(),stringifyReplacer,stringifyReviver]>}
   */
  static Stringifiers = new Map()

  /**
   * Registers the given stringification functions to the given type.
   * @template TSerializable
   * @template TSerialized
   * @param {new()=>TSerializable} type The type of the value being stringified. This will be compared with `instanceof`.
   * @param {stringifyReplacer<TSerializable,TSerialized>?} replacer A function that will be called for each matching
   *    type when JSON.stringify() is called.
   * @param {stringifyReviver<TSerializable,TSerialized>?} reviver A function that will be called for each matching
   *    object when JSON.parse() is called.
   * @param {string?} typeName The name to use for the type when serializing. By default, this is the "name" property
   *    of the specified constructor.
   */
  static RegisterStringifier(type, replacer, reviver, typeName) {
    if (typeof type !== 'function') {
      throw new Error("The parameter 'type' must be a constructor that can test against 'instanceof'.")
    }
    else if (type) {
      Stringifier.Stringifiers.set(typeName ?? type.name, [type, replacer, reviver])
    }
    else {
      throw new Error("Must at least specify a type to register.")
    }
  }

  /**
   * Unregisters the stringifier currently registered to the given type.
   * @template TSerializable
   * @param {(new()=>TSerializable)|string} type The type or type name of the value being stringified. This will be compared with
   *    `instanceof`.
   * @returns {boolean} True if it was found and unregistered; otherwise, false.
   */
  static UnregisterStringifier(type) {
    return type ? Stringifier.Stringifiers.delete(type.name ?? type) : false
  }

  /**
   * Gets the registered stringifier for the given type.
   * @template TSerializable
   * @template TSerialized
   * @param {(new()=>TSerializable)|string} type The type or type name of the value being stringified. This will be compared with
   *    `instanceof`.
   * @returns {[new()=>TSerializable,stringifyReplacer<TSerializable,TSerialized>?,stringifyReviver<TSerializable,TSerialized>?]?}
   *    The registered stringifier replacer and reviver.
   */
  static GetStringifier(type) {
    if (!type) {
      return []
    }
    let resolvedName = type
    if (typeof type === 'function') {
      for (let [key, [con]] of Stringifier.Stringifiers) {
        if (type == con) {
          resolvedName = key
          break
        }
      }
    }
    const stringifier = Stringifier.Stringifiers.get(resolvedName)
    return stringifier || []
  }

  /**
   * @param {*} value 
   * @returns 
   */
  static GetStringifierTypeForValue(value) {
    /** @type {(new())?} */
    let type = value?.__proto__?.constructor
    if (type) {
      for (let [key, [con]] of Stringifier.Stringifiers) {
        if (type == con) {
          return key
        }
      }
    }
    return null
  }

  /**
   * @template TSerializable
   * @template TSerialized
   * @param {any} value 
   * @returns {[new(),stringifyReplacer<TSerializable,TSerialized>?,stringifyReviver<TSerializable,TSerialized>?]} The registered stringifier replacer and reviver.
   */
  static GetStringifierForValue(value) {
    const type = Stringifier.GetStringifierTypeForValue(value)
    return Stringifier.GetStringifier(type)
  }

  /**
   * @param {string} typeName 
   * @param {*} decoded 
   * @returns {{$type:string,value:*}}
   */
  static #EncodeJsonObject(typeName, decoded) {
    return { '$type': typeName, 'value': decoded }
  }

  /**
   * @param {*} encoded 
   * @returns {[string,*]}
   */
  static #DecodeJsonObject(encoded) {
    if (typeof encoded === 'object' && encoded?.$type) {
      return [encoded.$type, encoded.value]
    }
    return [null, encoded]
  }

  /**
   * @template TSerializable
   * @template TSerialized
   * @param {string} key 
   * @param {TSerializable} value 
   * @returns {TSerialized} 
   */
  static Replacer(key, value) {
    const typeName = Stringifier.GetStringifierTypeForValue(value)
    const [_con, replacer, _reviver] = Stringifier.GetStringifier(typeName)
    if (replacer) {
      const unwrappedValue = replacer(key, value)
      return Stringifier.#EncodeJsonObject(typeName, unwrappedValue)
    }
    return value
  }

  /**
   * @template TSerializable
   * @template TSerialized
   * @param {string} key 
   * @param {TSerialized} value 
   * @returns {TSerializable} 
   */
  static Reviver(key, value) {
    const [typeName, wrappedValue] = Stringifier.#DecodeJsonObject(value)
    const [_con, _replacer, reviver] = Stringifier.GetStringifier(typeName)
    if (reviver) {
      return reviver(key, wrappedValue)
    }
    return value
  }

  static Stringify(value, space = null) {
    return JSON.stringify(value, Stringifier.Replacer, space)
  }

  static Parse(text) {
    return JSON.parse(text, Stringifier.Reviver)
  }
}
Stringifier.RegisterStringifier(Map, /*replacer*/(_, v) => Array.from(v.entries()), /*reviver*/(_, v) => new Map(v))







/**
 * @typedef _defaultCreateSettingsInstanceConfiguration Default CreateInstance configuration properties.
 * @property {string?} defaultNamespace The default namespace. When CreateInstance is called, the configuration is
 *    loaded into a transparent group. By default, this transparent group has no name, but this can be overriden by
 *    specifying a value for this property.
 * 
 * @typedef {_defaultCreateSettingsInstanceConfiguration & defaultCreateFromConfiguration} defaultSettingsCreateInstanceConfiguration
 *    Default CreateInstance configuration properties.
 */

/**
 * The top-level class for handling settings.
 */
class Settings {
  static #defaultNamespace = ''

  /**
   * @type {Settings}
   */
  static #instance

  /**
   * @type {Group}
   */
  #topGroup

  /**
   * Gets the global settings instance.
   * @type {Settings}
   */
  static get Instance() {
    let settings = Settings.#instance
    if (!settings) {
      settings = Settings.CreateInstance(settingsDefinitions, { defaultStore: 'localStorage' })
      Settings.#instance = settings
    }
    return settings
  }

  constructor() {
    this.#topGroup = new Group(Settings.#defaultNamespace, { 'settings': {} })
  }

  // Reload() {
  //     this.#Load(/*reloading*/ true)
  // }

  /**
   * Creates a new instance of Settings from the given configuration. From this instance, settings and groups defined
   * in the configuration can be retrieved.
   * @param {Object<string,settingConfiguration|groupConfiguration>} configurations An object with keys and their
   *    optionally nested setting or group configurations.
   * @param {defaultSettingsCreateInstanceConfiguration} defaultConfiguration Values to be used for the default
   *    configuration.
   * @returns An instance of Settings.
   */
  static CreateInstance(configurations, { defaultNamespace = Settings.#defaultNamespace, ...defaultConfiguration }) {
    const newInstance = new Settings()
    newInstance.#topGroup = Group.CreateFromConfiguration(defaultNamespace, {
      'settings': configurations
    }, defaultConfiguration)
    return newInstance
  }

  /**
   * Recursively save all settings.
   * @param {saveOptions} options Optional additional arguments for the setting store when calling `Save(options)`.
   */
  SaveAll({ force = false, ...options } = {}) {
    for (let setting of this.Enumerate(/*settingsOnly*/ true)) {
      setting.Save({ force, ...options })
    }
  }

  /**
   * Recursively resets and removes persisted settings that are identical to their default values. Note: This may not be desireable if the
   * user explicitly chose a default setting as calling this API could revert that selection if a subsequent change alters the default
   * value.
   * @param {saveOptions} options Optional additional arguments for the setting store when calling `ResetAndRemove(options)`.
   */
  PruneStoreDefaults({ force = false, ...options } = {}) {
    for (/** @type {Setting} */ let setting of this.Enumerate(/*settingsOnly*/ true)) {
      if (setting.Value == setting.DefaultValue) {
        setting.ResetAndRemove({ force, ...options })
      }
    }
  }

  /**
   * Adds the setting or group instance to the top-level settings.
   * @param {Setting|Group} settingOrGroup The setting or group being added.
   */
  Add(settingOrGroup) {
    // TODO: do key validation and add a parameter to create groups along the way.
    if (settingOrGroup instanceof Group || settingOrGroup instanceof Setting) {
      this.#topGroup.Add(settingOrGroup)
    }
    else if (settingOrGroup instanceof Object) {
      throw new TypeError(`Configuration objects should be added with AddConfiguration: ${settingOrGroup}`)
    }
    else {
      throw new SettingOrGroupTypeDefinitionError(`Configuration is not a Setting or Group configuration: ${settingOrGroup}`)
    }
  }

  /**
   * Adds a setting or group with the given configuration to the top-level settings.
   * @param {string} settingOrGroupName The identifier of the setting or group being added. If the value is null, the
   *    configuration specified will be parsed implicitly as children of the root group.
   * @param {settingConfiguration|groupConfiguration|string} configuration A JSON string or the parsed object
   *    configuration. If the group name is null, the value must be a JSON object and its entries will be treated as
   *    children to be added to the root namespace.
   */
  AddConfiguration(settingOrGroupName, configuration) {
    // TODO: do key validation and add a parameter to create groups along the way.
    if (typeof configuration === 'string' || configuration instanceof String) {
      configuration = JSON.parse(configuration)
    }

    if (settingOrGroupName === null) {
      settingOrGroupName = Settings.#defaultNamespace
    }
    if (settingOrGroupName === Settings.#defaultNamespace) {
      // If no name was provided, assume we're importing a raw configuration JSON.
      for (let [nextKey, nextValue] of Object.entries(configuration)) {
        const resolved = GroupEntry.CreateFromConfiguration(nextKey, nextValue, { defaultStore: this.#topGroup.Store, defaultCachePolicy: this.#topGroup.CachePolicy })
        this.#topGroup.Add(resolved)
      }
    }
    else {
      const resolved = GroupEntry.CreateFromConfiguration(settingOrGroupName, configuration, { defaultStore: this.#topGroup.Store, defaultCachePolicy: this.#topGroup.CachePolicy })
      this.#topGroup.Add(resolved)
    }
  }

  /**
   * Gets the Group or Setting with the specified key.
   * @param {string} key The path to the Group or Setting
   * @returns The Group or Setting instance. `undefined` or `null` if it does not exist.
   */
  Get(key) {
    return this.#topGroup.Get(key)
  }

  /**
   * Enumerates all descendant settings and groups.
   * @param {bool} settingsOnly True to only include settings; otherwise, groups and settings will be enumerated.
   *    Default: false.
   * @returns {Iterable<Group|Setting>} An enumeration of the descendant groups and settings.
   */
  Enumerate(settingsOnly = false) {
    return this.#topGroup.Enumerate(settingsOnly)
  }

  /**
   * Enumerates the top-level settings and groups.
   * @param {bool} settingsOnly True to only include settings; otherwise, groups and settings will be enumerated.
   *    Default: false.
   * @returns {Iterable<Group|Setting>} An enumeration of the top-level groups and settings.
   */
  EnumerateChildren(settingsOnly = false) {
    return this.#topGroup.EnumerateChildren(settingsOnly)
  }

  [Symbol.iterator]() {
    return this.Enumerate()
  }

  /**
   * Gets a JSON representation of the settings. This will include the states of all settings, including default values.
   * @returns An object that can be safely converted to a JSON string. The result can be safely exported or imported.
   */
  toJSON() {
    const result = {}
    for (let value of this.Enumerate(/*settingsOnly*/ true)) {
      //if (value.Value != value.DefaultValue) {
      result[value.Key] = JSON.stringify(value)
      //}
    }
    return result
  }

  /**
   * Registers a setting type constructor. Existing key names will be silently overwritten. Constructors or classes
   * should expect to be instantiated with the following arguments in order:
   * * The full key string of the setting.
   * * The configuration object for the setting.
   * ```
   * @param {new(keyName, settingConfiguration)=>Setting} settingType The class or constructor of a setting class.
   * @param {string?} keyName The optional identifier for the constructor. If not specified, the constructor name will
   *    be used.
   */
  RegisterSettingType(settingType, keyName) {
    Setting.RegisterType(settingType, keyName)
  }

  /**
   * Registers the given setting store with the specified key name. This correlates with the `Setting.Store` property
   * for `Setting` instances.
   * @param {SettingStore} storeInstance The store instance being registered.
   * @param {string} keyName The identifier with which to register the setting store.
   */
  RegisterSettingStore(storeInstance, keyName) {
    SettingStore.RegisterStoreInstance(storeInstance, keyName)
  }

  /**
   * Gets the default tag applied to all settings that are intended to be included when retrieving all settings for
   * display to a user. This can be combined with `Enumerate()` or `EnumerateChildren()` to filter on the
   * `Setting.Tags` property.
   */
  get IncludeAllSettingsTag() {
    return IncludeAllSettingsTag
  }

  #ImportRecursive(key, value, errors) {
    if (value instanceof Object && !(value instanceof String)) {
      for (let [nextKey, nextValue] of Object.entries(value)) {
        let nextKeyFull = key ? `${key}.${nextKey}` : nextKey
        this.#ImportRecursive(nextKeyFull, nextValue, errors)
      }
    }
    else {
      const resolvedSetting = this.Get(key)
      if (resolvedSetting instanceof Group) {
        errors.push(`Imported setting points to a group instead of a setting: ${key}`)
      }
      else if (!resolvedSetting) {
        errors.push(`Imported setting has not been defined yet: ${key}`)
      }
      else if (value == undefined) {
        errors.push(`Skipping key with undefined value: ${resolvedSetting.Key}`)
      }
      else {
        resolvedSetting.Value = JSON.parse(value, Stringifier.Reviver)
        // console.log(`Updating: ${resolvedSetting.Key}:${JSON.parse(value)}`)
      }
    }
  }

  /**
   * Imports a collection of setting keys to stringified values.
   * @param {Object<string,string>} obj The setting values to import. Keys are the full setting keys and values must be
   *    valid JSON strings that will be parsed as they are imported.
   * @throws {NonCriticalImportError} One or more errors occurred during import.
   */
  Import(obj) {
    const errors = []
    if (typeof obj === 'string' || obj instanceof String) {
      obj = JSON.parse(obj, Stringifier.Reviver)
    }
    if (!(obj instanceof Object)) {
      errors.push(`Value is not importable to Settings. Import(obj) requires an object with JSON encoded values. Object: ${obj}`)
    }
    this.#ImportRecursive(null, obj, errors)

    if (errors.length > 0) {
      const limit = 5
      throw new NonCriticalImportError(`One or more errors occurred while importing settings. See the 'ErrorContext' proprty for more information. Showing the first ${limit} of ${errors.length} errors:\n  ${errors.slice(0, limit).join('\n  ')}`, errors)
    }
  }

  /**
   * 
   * @param {*} groupOrSetting 
   * @param {*} grouped 
   * @param {*} includeDefaults 
   * @returns {exportedSettingsGrouped}
   */
  #ExportRecursive(groupOrSetting, grouped, includeDefaults) {
    if (groupOrSetting instanceof Group) {
      let result = {}
      let iterable = grouped ? groupOrSetting.EnumerateChildren() : groupOrSetting.Enumerate()
      for (const value of iterable) {
        if (!grouped && value instanceof Group) {
          continue
        }
        const childValue = this.#ExportRecursive(value, grouped, includeDefaults)
        if (childValue != undefined && (!(childValue instanceof Object) || Object.keys(childValue).length != 0)) {
          result[grouped ? value.ShortKey : value.Key] = childValue
        }
      }
      return result
    }
    else {
      if (groupOrSetting instanceof Setting && (includeDefaults || groupOrSetting.Value != groupOrSetting.DefaultValue)) {
        return JSON.stringify(groupOrSetting.Value, Stringifier.Replacer)
      }
    }
  }

  /**
   * Exports the settings to a JSON object of keys to stringified values. This object can be safely stringified.
   * @param {Object} options Options for exporting.
   * @param {boolean} options.grouped True to nest settings into child objects for each group or false to export a flat
   *    object of keys to values. Deep JSON trees can sometimes be helpful or save space, but can also have the
   *    opposite effect. Default: false.
   * @param {boolean} options.includeDefaults True to include values that are equivalent to their defaults or false to
   *    exclude values in their default states. Default: false.
   * @returns {Object<string,string|Object<string,string|{}>>} Either an object with all properties being strings if
   *    `includeDefaults` is false; otherwise, an object with nested objects where leaves are all strings.
   */
  Export(options = { grouped: false, includeDefaults: false }) {
    return this.#ExportRecursive(this.#topGroup, options.grouped, options.includeDefaults)
  }
}

/**
 * A proxy handler that works with both `Settings` and `Group` to allow us to simulate indexers over the settings and
 * groups contained in the instances.
 * @type {ProxyHandler<Settings|Group>}
 */
const settingsOrGroupProxyHandler = {
  targetChildKeySelector(target) {
    if (!(target instanceof Group) || target.Key.length == 0) {
      return (child) => child.Key
    }
    else {
      const prefix = `${target.Key}.`
      return (child) => child.Key.startsWith(prefix) ? child.Key.substring(prefix.length) : child.Key
    }
  },
  get(target, p, _receiver) {
    // TODO: Reconsider including the reflected properties.
    // Default members
    if (Reflect.has(target, p)) {
      const value = target[p]
      return value instanceof Function ? value.bind(target) : value
    }

    // Setting lookup
    const resolved = target.Get(p)
    if (resolved instanceof Setting) {
      return resolved.Value
    }
    else if (resolved instanceof Group) {
      // throw new Error(`Key points to a Group instead of a Setting: ${key}`)
      return new Proxy(resolved, settingsOrGroupProxyHandler)
    }
    else {
      const matches = getSprllingSugjeschyuns(p ?? "", this.ownKeys(target))
      throw new Error(`Setting has not been defined: ${p}. ${matches.length > 0 ? `Did you mean one of these? ${matches.slice(0, 3).map(([word, _]) => word).join(", ")}` : ""}`)
    }
  },
  has(target, p) {
    // TODO: Reconsider including the reflected properties.
    return !!target.Get(p)
    return Reflect.has(target, p) || !!target.Get(p)
  },
  set(target, p, value, _receiver) {
    // Default members
    if (Reflect.has(target, p)) {
      if (target.Get(p)) {
        throw Error(`Key conflicts with a property of the Settings instance. This key can only be set using \`(<Settings instance>).Get('${p}').Value\`.`)
      }
      else {
        throw Error(`Direct members of the Settings instance cannot be changed: ${p}`)
      }
    }

    // Setting lookup
    const resolved = target.Get(p)
    if (resolved instanceof Setting) {
      resolved.Value = value
      return true
    }
    else if (resolved instanceof Group) {
      throw new Error(`Groups cannot be redefined through the indexer. Use \`(<Settings instance>).Add()\` instead: ${p}`)
    }
    else {
      throw new Error(`Setting has not been defined: ${p}`)
    }
  },
  ownKeys(target) {
    // TODO: Reconsider including the reflected properties.
    const realOwnKeys = Reflect.ownKeys(target)
    //.filter((e) => e instanceof Setting)
    return [...realOwnKeys, ...[...target.Enumerate()].map(this.targetChildKeySelector(target))]
  },
  getOwnPropertyDescriptor(target, p) {
    // TODO: Reconsider including the reflected properties.
    const realDescriptor = Reflect.getOwnPropertyDescriptor(target, p)
    if (!realDescriptor) {
      const resolved = target.Get(p)
      if (resolved) {
        /**
         * @type {PropertyDescriptor}
         */
        const base = {
          configurable: true,
          enumerable: true
        }
        if (resolved instanceof Group) {
          return Object.assign(base, {
            writable: false
          })
        }
        else {
          return Object.assign(base, {
            get: () => resolved.Value,
            set: (value) => { resolved.Value = value; return true }
          })
        }
      }
    }
    return realDescriptor
  }
}

/**
 * Settings manager. Indexing into settings (`Settings['key']`) provides direct access to values while accessing
 * through the `Get('key')` method provides access to the setting or group instance. Object reflection
 * (`Object.entries(Settings)`) yields key and value pairs. Enumeration/iteration (`[...Settings]`) yields key and
 * Setting/Group pairs.
 * @type {Settings}
 */
const simpleHandler = new Proxy(Settings.Instance, settingsOrGroupProxyHandler)
export { simpleHandler as default, Settings as SettingsCollection }
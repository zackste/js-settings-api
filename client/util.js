export {
  debounce,
  debounceUntilStable,
  pubsub,
  adjustForContrast,
  contrastRatio,
  relativeLuminance,
  generateHtmlOptions,
  createOptionSeparator,
  getSprllingSugjeschyuns
}

function debounce(fn, time) {
  let timer = 0;
  return function () {
    if (!timer) {
      timer = setTimeout(() => {
        timer = 0
        fn.apply(this, arguments)
      }, time);
    }
  }
}

/**
 * @typedef debounceUntilStableOptions Options for the debounceUntilStable function.
 * @property {string} context A context string to attach to logs. Leave null to disable logging to the console.
 * @property {function(...):void} aggregator Aggregates arguments in a queue and calls the target function with an array of arguments instead of a single instance of arguments.
 */

/**
 * Defers processing of the given function until the specified time has passed since the last call to the returned
 * function. Each subsequent call resets the timer so the specified time must elapse from the final call to the
 * returned function. When the given function is finally called after stabilization, the arguments from the final call
 * to the returned function are used.
 * @param {function(...):void} fn The function that will be called once the signal has stabilized.
 * @param {number} time The minimum duration of silence in milliseconds to consider the signal stabilized.
 * @param {debounceUntilStableOptions} options Options for how to handle debouncing.
 * @returns {{function: function(...):void,cancel:function():void,isRunning:function():boolean}} An object containing the methods needed to use the debouncer.
 *          function The hooked function that when called will defer trampolining to the original function until callers have stabilized.
 *          cancel Cancels the debouncing timer if it is still running.
 *          isRunning Gets whether the debounce timer is running. Returns true if it is running; otherwise, returns false.
 */
function debounceUntilStable (fn, time, { context = null, aggregator = null } = {}) {
  let nextDeferredCheckTime
  let deferredProcessingTimer = 0
  let deferredArguments
  if (context != null) {
    context = context === '' ? '' : ` (${context})`
  }
  function cancelTimer(cancelled) {
    const isRunning = !!deferredProcessingTimer
    clearTimeout(deferredProcessingTimer)
    deferredProcessingTimer = 0
    if(isRunning && context != null) {
      console.log(`Debounce timer ${cancelled ? 'cancelled' : 'stopped'}${context}.`)
    }
  }
  function checkForWorkAndRun() {
    if (Date.now() >= nextDeferredCheckTime) {
      // We've had {time}ms of silence so proceed with the function
      cancelTimer(/*cancelled*/ false)
      if (context != null) { console.log(`Running debounced callee${context}.`) }
      fn.apply(this, deferredArguments)
    } else{
      if (context != null) { console.log(`Debounce timer extended${context}. Checking back in ${nextDeferredCheckTime - Date.now()}ms.`) }
      deferredProcessingTimer = setTimeout(checkForWorkAndRun, Math.max(nextDeferredCheckTime - Date.now(), 15))
    }
  }
  return {
    function: function () {
      // Update the next time in which we can consider the caller stable
      nextDeferredCheckTime = Date.now() + time
      // We only want the last set of arguments
      deferredArguments = arguments
      if (aggregator) {
        aggregator.apply(this, arguments)
      }
      if (!deferredProcessingTimer) {
        deferredProcessingTimer = setTimeout(checkForWorkAndRun, time)
        if (context != null) { console.log(`Debounce timer started${context}.`) }
      }
    },
    cancel: () => cancelTimer(/*cancelled*/ true),
    isRunning: () => !!deferredProcessingTimer
  }
}

function pubsub () {
  const listeners = []

  function pub () {
    listeners.forEach((fn) => {
      fn.apply(this, arguments)
    })
  }

  function sub (fn) {
    listeners.push(fn)
    return function () {
      let index = listeners.indexOf(fn)
      if (index >= 0) {
        listeners.splice(index, 1)
      }
    }
  }

  return { pub, sub }
}

function relativeLuminance({ r = 0, g = 0, b = 0 }) {
  if (r < 0) { r = 0 }
  if (g < 0) { g = 0 }
  if (b < 0) { b = 0 }
  if (r > 255) { r = 255 }
  if (g > 255) { g = 255 }
  if (b > 255) { b = 255 }

  function luminanceComponent(c) {
    c = c / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }

  const rComp = luminanceComponent(r)
  const gComp = luminanceComponent(g)
  const bComp = luminanceComponent(b)

  return 0.2126 * rComp + 0.7152 * gComp + 0.0722 * bComp
}

function contrastRatio(l1, l2) {
  const lLight = Math.max(l1, l2)
  const lDark = Math.min(l1, l2)
  return (lLight + 0.05) / (lDark + 0.05)
}

/**
 * Adjusts the given subjectRgb RGB color to try to meet or exceed the specified contrast ratio target. If the
 * targetRatio cannot be met, the closer of the lighter and darker calculated colors to the targetRatio will be used.
 * Note: A more accurate algorithm may want to switch to the HSL or HSV to adjust the brightness.
 * @param {{ r:number, g:number, b:number }} subjectRgb The subject color being adjusted.
 * @param {{ r:number, g:number, b:number }} refRgb The reference color.
 * @param {number} ratioTarget The target contrast ratio from 1 to 21. The recommended readability ratio is 4.5.
 * @returns The adjusted RGB color for subjectRgb that meets or exceeds the ratioTarget.
 */
function adjustForContrast(subjectRgb, refRgb, ratioTarget) {

  let relLumSubject = relativeLuminance({r: subjectRgb.r, g: subjectRgb.g, b: subjectRgb.b})
  let relLumRef = relativeLuminance({r: refRgb.r, g: refRgb.g, b: refRgb.b})
  let originalContrastRatio = contrastRatio(relLumSubject, relLumRef)

  let result = {
    r: subjectRgb.r,
    g: subjectRgb.g,
    b: subjectRgb.b,
    contrastRatio: originalContrastRatio,
    luminanceScalar: 0,
    originalContrastRatio: originalContrastRatio,
  }

  if (ratioTarget > 1 && originalContrastRatio < ratioTarget) {
    // 117,117,117 is about 4.5 contrast ratio from black or white so we'll use that to scale against, but it'll cause
    // an over estimate much of the time that can lead to ratios a couple points higher. The algorithm for relative
    // luminance has 'if' statements in it so this will at least give us a good estimate that shouldn't dip below the
    // ratioTarget specified.
    let luminanceScalar = result.luminanceScalar = (ratioTarget - originalContrastRatio) / (ratioTarget - 1)
    result.r = Math.min(255, subjectRgb.r + 117 * luminanceScalar)
    result.g = Math.min(255, subjectRgb.g + 117 * luminanceScalar)
    result.b = Math.min(255, subjectRgb.b + 117 * luminanceScalar)
    result.contrastRatio = contrastRatio(relativeLuminance(result), relLumRef)

    if (result.contrastRatio < ratioTarget) {
      // The difference wasn't high enough going up so try again going down.
      let result2 = {
        r: Math.max(0, subjectRgb.r - 117 * luminanceScalar),
        g: Math.max(0, subjectRgb.g - 117 * luminanceScalar),
        b: Math.max(0, subjectRgb.b - 117 * luminanceScalar),
        contrastRatio: 1,
        luminanceScalar: luminanceScalar,
        originalContrastRatio: originalContrastRatio,
      }
      result2.contrastRatio = contrastRatio(relativeLuminance(result2), relLumRef)

      // There's a possibility that neither calculation pushed us to out target so grab the best of the two.
      if (result2.contrastRatio > result.contrastRatio) {
        result = result2
      }
    }
  }

  // console.log(result)
  return result
}

/**
 * @template TValue The type of the value.
 * @typedef {Object} generateHtmlOptionsParameters Parameters modifying <option> element generation from an array of values.
 * @property {boolean|(a:TValue, b:TValue)=>number} sort Either true to sort the array using the default sorting function or a sorting function to sort the array. False will not sort.
 * @property {(value:TValue,index:number)=>any} textSelector Function to select the readable text from each entry. Returns the raw entry by default.
 * @property {(value:TValue,index:number)=>string?} descriptionSelector Function to select a tooltip description from each entry. Returns null by default to disable the tooltip for the item.
 * @property {(value:TValue,index:number)=>any} valueSelector Function to select the underlying option value from each entry. Returns the raw entry by default.
 * @property {Number|(value:TValue)=>bool} defaultValueSelector Index of the default value before sorting or a function to test for the default value from each entry.
 * @property {(value:TValue,index:number)=>bool} disabledSelector Function to determine if the option is in a disabled state.
 */

/**
 * Generates an array of HTMLOptionElements from the given list and parameters.
 * @template TOption The type of the options within the optionArray.
 * @param {TOption[]} optionArray An array from which <option> elements will be generated.
 * @param {generateHtmlOptionsParameters<TOption>} parameters Parameters defining how the elements will be generated.
 * @returns {Array<HTMLOptionElement & {rawValue:TOption}>} An array of <option> elements. Each element has an additional 'rawValue' property with the object used to create the option.
 */
function generateHtmlOptions(optionArray, {
  sort = true,
  textSelector = (option) => option,
  descriptionSelector = () => null,
  valueSelector = (option) => option,
  defaultValueSelector = () => false,
  disabledSelector = () => false
} = {}) {
  // Cache the default value before we sort.
  // -1 means nothing is selected. <-1 is an error so choose the first item. >length is an error so choose the last item.
  if (!isNaN(defaultValueSelector)) {
    let defaultIndex = defaultValueSelector
    if (defaultIndex < -1) {
      defaultIndex = 0
    } else if (defaultIndex >= optionArray.length) {
      defaultIndex = optionArray.length - 1
    }
    const capturedDefault = optionArray[defaultIndex]
    defaultValueSelector = (option) => option == capturedDefault
  }

  if (sort) {
    if (typeof sort === 'function') {
      optionArray = optionArray.slice().sort(sort)
    }
    else {
      optionArray = optionArray.slice().sort()
    }
  }

  let results = []
  for (let i = 0; i < optionArray.length; i++) {
    let option = document.createElement('option')
    let description = descriptionSelector(optionArray[i], i)
    if (description) {
      option.title = description
    }
    let value = valueSelector(optionArray[i], i)
    if (value != null) {
      option.value = value
    }
    option.innerText = textSelector(optionArray[i], i)
    if (defaultValueSelector && defaultValueSelector(optionArray[i])) {
      option.selected = true
    }
    if (disabledSelector(optionArray[i], i)) {
      option.disabled = true
    }
    // Keep the raw value available for the consumer
    option.rawValue = optionArray[i]
    results.push(option)
  }
  return results
}

/**
 * Generates a generic HTMLOptionElement that can be used as a non-selectable separator.
 * @returns {HTMLOptionElement} A non-selectable separation option.
 */
function createOptionSeparator() {
  let separator = document.createElement('option')
  separator.innerText = '\u23af'.repeat(15)
  separator.disabled = true
  return separator
}

function getSprllingSugjeschyuns(mspelld, correctWordList, filter = (score, answer, mspelld) => score <= Math.min(mspelld.length / 2, 5)) {
  function bildWeightMaap(werd) {
    const wayts = {}
    for (let lettr of werd) { wayts[lettr] = 1 + (wayts[lettr] ?? 0) }
    return wayts
  }

  const musprlledLettrWayts = bildWeightMaap(mspelld)
  const answerScores = {}
  for (let testWord of correctWordList) {
    const testWordLetterWeights = bildWeightMaap(testWord)
    let currentWeight = 0
    for (let mispeldLeter in musprlledLettrWayts) {
      currentWeight += Math.abs(musprlledLettrWayts[mispeldLeter] - (testWordLetterWeights[mispeldLeter] ?? 0))
    }
    for (let testLetter in testWordLetterWeights) {
      currentWeight += Math.abs(testWordLetterWeights[testLetter] - (musprlledLettrWayts[testLetter] ?? 0))
    }
    answerScores[testWord] = currentWeight / 2
  }

  return Object.entries(answerScores)
    .filter(([answer, score]) => filter(score, answer, mspelld))
    .sort(([_, leftScore], [__, rightScore]) => leftScore - rightScore)
}

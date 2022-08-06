export { debounce, debounceUntilStable, pubsub }

function debounce (fn, time) {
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
 * Defers processing of the given function until the specified time has passed since the last call to the returned
 * function. Each subsequent call resets the timer so the specified time must elapse from the final call to the
 * returned function. When the given function is finally called after stabilization, the arguments from the final call
 * to the returned function are used.
 * @param {function(...):void} fn The function that will be called once the signal has stabilized.
 * @param {number} time The minimum duration of silence in milliseconds to consider the signal stabilized.
 * @param {string} context A context string to attach to logs.
 * @returns {{function: function(...):void,cancel:function():void,isRunning:function():boolean}} An object containing the methods needed to use the debouncer.
 *          function The hooked function that when called will defer trampolining to the original function until callers have stabilized.
 *          cancel Cancels the debouncing timer if it is still running.
 *          isRunning Gets whether the debounce timer is running. Returns true if it is running; otherwise, returns false.
 */
function debounceUntilStable (fn, time, context = null) {
  let nextDeferredCheckTime
  let deferredProcessingTimer = 0
  let deferredArguments
  if (context) {
    context = ` (${context})`
  } else {
    context = ''
  }
  function cancelTimer(cancelled) {
    const isRunning = !!deferredProcessingTimer
    clearTimeout(deferredProcessingTimer)
    deferredProcessingTimer = 0
    if(isRunning) {
      console.log(`Debounce timer ${cancelled ? 'cancelled' : 'stopped'}${context}.`)
    }
  }
  function checkForWorkAndRun() {
    if (Date.now() >= nextDeferredCheckTime) {
      // We've had {time}ms of silence so proceed with the function
      cancelTimer(/*cancelled*/ false)
      console.log(`Running debounced callee${context}.`)
      fn.apply(this, deferredArguments)
    } else{
      console.log(`Debounce timer extended${context}. Checking back in ${nextDeferredCheckTime - Date.now()}ms.`)
      deferredProcessingTimer = setTimeout(checkForWorkAndRun, Math.max(nextDeferredCheckTime - Date.now(), 15))
    }
  }
  return {
    function: function () {
      // Update the next time in which we can consider the caller stable
      nextDeferredCheckTime = Date.now() + time
      // We only want the last set of arguments
      deferredArguments = arguments
      if (!deferredProcessingTimer) {
        deferredProcessingTimer = setTimeout(checkForWorkAndRun, time)
        console.log(`Debounce timer started${context}.`)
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



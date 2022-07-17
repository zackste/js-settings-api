export { debounce, pubsub }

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



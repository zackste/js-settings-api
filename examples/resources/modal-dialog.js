const maxStackSizeAttribute = 'maxstacksize'

/**
 * @event HTMLElement#dismiss A dismissal event dispatched to each dialog being dismissed.
 * @type {CustomEvent}
 * @property {Object} detail
 * @property {HTMLElement} detail.dialog The dialog being dismissed.
 */

/**
 * An element that shows specified content in a modal style with a light-dismiss frame.
 */
export class ModalDialog extends HTMLElement {
  /** @type {HTMLDivElement} */ #lightDismiss
  /** @type {HTMLDivElement} */ #dialog
  /** @type {number} */ #maxStackSize = 5
  /** @type {boolean} */ #initialized = false

  connectedCallback() {
    if (this.#initialized && this.children.length > 0) {
      return
    }

    const styleSheet = this.appendChild(document.createElement('link'))
    styleSheet.href = 'resources/modal-dialog.css'
    styleSheet.rel = 'stylesheet'

    this.#lightDismiss = this.appendChild(document.createElement('div'))
    this.#lightDismiss.classList.add('light-dismiss')
    this.#lightDismiss.title = 'Click to dismiss'
    // TODO: determine if we want this as a tab stop since we're interecepting the Escape key already. As a side
    // effect, this will highlight the whole window if it's a tab stop.
    // this.#lightDismiss.tabIndex = 1
    this.#lightDismiss.addEventListener('click', this.#click.bind(this))
    this.#lightDismiss.addEventListener('keypress', this.#keyboardClickCheck.bind(this))

    this.#dialog = this.appendChild(document.createElement('div'))
    this.#dialog.classList.add('dialog-container')

    document.body.addEventListener('keydown', this.#globalKeyboardDismissCheck.bind(this))

    this.#updateMaxStackSize()

    this.#initialized = true
  }

  /**
   * @param {string} name 
   * @param {string} oldValue 
   * @param {string} newValue 
   */
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue) {
      if (name === maxStackSizeAttribute) {
        this.#updateMaxStackSize()
      }
    }
  }

  static get observedAttributes() {
    return [
      maxStackSizeAttribute
    ]
  }

  /**
   * @param {MouseEvent} _me 
   */
  #click(_me) {
    this.dismiss()
  }

  /**
   * @param {KeyboardEvent} keyboardEvent 
   */
  #keyboardClickCheck(keyboardEvent) {
    if (keyboardEvent.key === 'Enter' || keyboardEvent.key === ' ') {
      keyboardEvent.preventDefault()
      this.#click()
    }
  }

  #globalKeyboardDismissCheck(keyboardEvent) {
    if (keyboardEvent.key === 'Escape' && this.isVisible) {
      keyboardEvent.preventDefault()
      this.dismiss()
    }
  }

  #updateMaxStackSize() {
    const maxStackSize = this.getAttribute(maxStackSizeAttribute)
    if (maxStackSize != null) {
      if (isNaN(maxStackSize) || maxStackSize <= 0) {
        throw Error("Max stack size must be a number greater than 0.")
      }
      this.#maxStackSize = maxStackSize
    }
  }

  /**
   * Dismisses the top-most dialog. If additional dialogs are still in the stack, the next one on top after popping
   * will be shown. If the stack is empty, the whole control is hidden.
   * @param {HTMLElement?} dialog The dialog element being dismissed. This should be the same as what was passed
   *    to .show(). If null, the currently visible dialog will be dismissed or no dialogs will be dismissed if there
   *    are no dialogs in the queue.
   * @param {boolean} force Forces the dialog to close. This is useful when cancelling changes. Default: false.
   * @param {any?} context A value passed along to the `detail.context` property of the event as it's sent to
   *    handlers. Default: null.
   * @returns {boolean} True if the dialog was dismissed or false if the dismissal was cancelled or there were no
   *    dialogs to dismiss.
   * @throws {Error} The given dialog is not a child of this modal instance.
   * @fires HTMLElement#dismiss The specified dialog will be dispatched a 'dismiss' event.
   */
  dismiss(dialog = null, force = false, context = null) {
    let canDismiss = true
    let dismissed = false
    if (!dialog && context) {
      throw Error("Must specify the specific dialog being dismissed if passing a context state")
    }
    if (!dialog && this.#dialog) {
      dialog = this.#dialog.lastElementChild
    }
    if (dialog && this.#dialog != dialog.parentElement) {
      throw Error("Cannot dismiss a dialog that isn't a child if this element")
    }
    if (this.#dialog && dialog) {
      const dismissEvent = new CustomEvent('dismiss', {
        cancelable: !force,
        detail: {
          dialog,
          context,
        },
      })
      canDismiss = dialog.dispatchEvent(dismissEvent)
      if (canDismiss && this.#lightDismiss) {
        dialog.remove()
        dismissed = true
      }
    }
    if (this.#dialog && canDismiss && !this.#dialog.lastElementChild) {
      this.classList.remove('visible')
    }
    return dismissed
  }

  /**
   * Empties the entire dialog stack by dismissing each dialog forcefully.
   * @returns {boolean} True if all dialogs were dismissed or false if at least one dialog could not be dismissed.
   */
  dismissAll() {
    if (this.#lightDismiss && this.#dialog) {
      let previousLastElement
      while (this.#dialog.lastElementChild && previousLastElement !== this.#dialog.lastElementChild) {
        // Loop protection in case a bug pops up in dismiss().
        previousLastElement = this.#dialog.lastElementChild
        if (!this.dismiss(this.#dialog.lastElementChild, /*force*/ true)) {
          return false
        }
      }
      if (previousLastElement && previousLastElement === this.#dialog.lastElementChild) {
        console.warn("Could not pop the top-most dialog.", this.#dialog.lastElementChild)
        return false
      }
    }
    return true
  }

  /**
   * Shows the given content in a modal dialog. If the modal dialog is already shown, the existing content is pushed
   * down the stack and this content shown.
   * @param {HTMLDivElement} content The content to show within the dialog.
   * @throws {Error} The maximum number of displayed dialogs was exceeded.
   */
  show(content) {
    if (this.#lightDismiss && this.#dialog) {
      if (this.#dialog.children.length >= this.#maxStackSize) {
        throw Error(`Max stack size of ${this.#maxStackSize} exceeded.`)
      }

      this.#dialog.append(content)
      this.classList.add('visible')
    }
  }

  /**
   * Gets whether any modal content is shown.
   * @returns {boolean} True if visible; otherwise, false.
   */
  get isVisible() {
    return this.classList.contains('visible')
  }

  /**
   * Gets the number of content elements in the stack.
   * @returns {number} The number of elements in the dialog stack.
   */
  get stackSize() {
    if (this.#dialog) {
      return this.#dialog.children.length
    }
  }
}
window.customElements.define("modal-dialog", ModalDialog)
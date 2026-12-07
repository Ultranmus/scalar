import { isShadowRoot } from '@scalar/helpers/dom/is-shadow-root'

/** Give an embedded dialog a focus return target in browsers that leave clicked buttons unfocused. */
export const focusDialogOpener = (event: MouseEvent): void => {
  const { currentTarget } = event
  if (currentTarget instanceof HTMLElement && isShadowRoot(currentTarget.getRootNode())) {
    currentTarget.focus({ preventScroll: true })
  }
}

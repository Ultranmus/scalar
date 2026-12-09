<script setup lang="ts">
import { ScalarTeleportRoot } from '@scalar/components/teleport'
import { useClipboard } from '@scalar/use-hooks/useClipboard'
import { createWorkspaceEventBus } from '@scalar/workspace-store/events'
import { getResolvedPathItem } from '@scalar/workspace-store/helpers/for-each-path-item-operation'
import { getResolvedRef } from '@scalar/workspace-store/helpers/get-resolved-ref'
import { EXTERNAL_EXAMPLES } from '@scalar/workspace-store/helpers/use-external-examples'
import {
  mergeSecurity,
  prepareServerSelection,
} from '@scalar/workspace-store/request-example'
import { useTimeoutFn } from '@vueuse/core'
import {
  computed,
  nextTick,
  onMounted,
  onScopeDispose,
  provide,
  ref,
  shallowRef,
  useId,
  useTemplateRef,
  watch,
} from 'vue'

import { generateClientOptions } from '../code-example/helpers/generate-client-options'
import { useSchemaExpansion } from '../schema/expansion'
import { getOperationPath } from '../shared/get-operation-path'
import { subscribeSelections } from '../shared/subscribe-selections'
import { provideDocumentOutline } from '../shared/use-document-outline'
import {
  decodeSchemaAnchor,
  encodeSchemaAnchorForUrl,
  findLegacySchemaAnchor,
  findAlternateSchemaAnchor,
  getOperationPropertyFromUrl,
  type OperationPropertyLink,
  RESPONSE_PROPERTY_TARGET,
  SCHEMA_ANCHOR_PARAM,
  setOperationPropertyInUrl,
} from './helpers/response-property-target'
import OperationRenderer from './OperationRenderer.vue'
import type { OperationProps, OperationRendererProps } from './types'

const {
  store,
  path,
  method,
  id,
  headingLevel,
  // An absent Boolean prop would otherwise force light mode.
  darkMode = undefined,
  onTestRequest,
} = defineProps<OperationProps>()

const generatedId = useId()
const operationId = computed(() => id ?? `operation-${generatedId}`)
type OperationContext = NonNullable<ReturnType<typeof getOperationPath>> &
  Pick<OperationProps, 'store' | 'path' | 'method'>

const context = computed<OperationContext | undefined>((previous) => {
  const activeDocument = store.workspace.activeDocument
  const current = getOperationPath(activeDocument, path, method)
  if (current) {
    return { ...current, store, path, method }
  }

  // Keep the operation paired with its source document on a document switch.
  if (
    previous &&
    previous.document !== activeDocument &&
    previous.store === store &&
    previous.path === path &&
    previous.method === method
  ) {
    return previous
  }

  return undefined
})
const server = computed(() => {
  const document = context.value?.document
  return document
    ? prepareServerSelection(document, {
        documentUrl: document['x-scalar-original-source-url'],
      })
    : null
})
const securitySchemes = computed(() => {
  const document = context.value?.document
  return mergeSecurity(
    getResolvedRef(document?.components)?.securitySchemes,
    undefined,
    store.auth,
    document?.['x-scalar-navigation']?.name ?? '',
  )
})
const options = computed<OperationRendererProps['options']>(() => ({
  layout: 'modern',
  hideModels: true,
  expandAllParameters: true,
  expandAllResponses: false,
  expandAllSchemaProperties: false,
  maxVisibleRequestBodyProperties: 12,
  orderRequiredPropertiesFirst: true,
  orderSchemaPropertiesBy: 'alpha',
  schemaKeyboardNav: false,
  showOperationId: false,
  hideTestRequestButton: !onTestRequest,
}))

const clientOptions = generateClientOptions()
const eventBus = createWorkspaceEventBus()
const anchorCopyStatus = ref('')
const { start: clearAnchorCopyStatus } = useTimeoutFn(
  () => (anchorCopyStatus.value = ''),
  3000,
  { immediate: false },
)
const { copyToClipboard } = useClipboard({
  notify: (message) => {
    anchorCopyStatus.value = message
    clearAnchorCopyStatus()
  },
})
const scrollTargetId = ref('')
const expansion = useSchemaExpansion(scrollTargetId)
const propertyTarget = shallowRef<OperationPropertyLink>()
provide(RESPONSE_PROPERTY_TARGET, propertyTarget)
const operationRoot = useTemplateRef<HTMLElement>('operationRoot')

const scrollToFragment = async (): Promise<void> => {
  const url = new URL(window.location.href)
  const target = decodeSchemaAnchor(url.hash.slice(1))
  if (!target.startsWith(`${operationId.value}.`)) {
    scrollTargetId.value = ''
    propertyTarget.value = undefined
    return
  }

  propertyTarget.value = getOperationPropertyFromUrl(url)
  scrollTargetId.value = target
  await nextTick()
  if (scrollTargetId.value !== target) {
    return
  }

  const root = operationRoot.value
  if (!root) {
    return
  }
  const canonical = Array.from(root.querySelectorAll<HTMLElement>('[id]')).find(
    (element) => element.id === target,
  )
  const legacy = url.searchParams.has(SCHEMA_ANCHOR_PARAM)
    ? undefined
    : findLegacySchemaAnchor(root, target)
  const element = target.includes('.~')
    ? (legacy ?? canonical ?? findAlternateSchemaAnchor(root, target))
    : (canonical ?? legacy ?? findAlternateSchemaAnchor(root, target))
  element?.scrollIntoView?.({ block: 'start' })
  element?.focus({ preventScroll: true })
}

const onHashChange = (): void => {
  void scrollToFragment()
}

onMounted(() => {
  watch([context, operationId], onHashChange, {
    immediate: true,
    flush: 'post',
  })
  window.addEventListener('hashchange', onHashChange)
  onScopeDispose(() => window.removeEventListener('hashchange', onHashChange))
})

if (headingLevel !== undefined) {
  provideDocumentOutline('operation', headingLevel)
}
provide(EXTERNAL_EXAMPLES, () => store.externalExamples())

const subscriptions = [
  subscribeSelections(eventBus, () => store),
  eventBus.on('ui:open:client-modal', (request) => {
    if (request && onTestRequest) {
      onTestRequest({
        method,
        path,
        exampleName: request.exampleName,
        requestBodyCompositionSelection:
          request.requestBodyCompositionSelection,
      })
    }
  }),
  eventBus.on(
    'copy-url:nav-item',
    ({ id: targetId, requestBodyProperty, responseProperty, schemaAnchor }) => {
      const url = new URL(window.location.href)
      url.hash = schemaAnchor ? encodeSchemaAnchorForUrl(targetId) : targetId
      if (schemaAnchor) {
        url.searchParams.set(SCHEMA_ANCHOR_PARAM, '1')
      } else {
        url.searchParams.delete(SCHEMA_ANCHOR_PARAM)
      }
      setOperationPropertyInUrl(
        url,
        requestBodyProperty
          ? { ...requestBodyProperty, requestBody: true }
          : responseProperty,
      )
      anchorCopyStatus.value = ''
      void copyToClipboard(url.href)
    },
  ),
]
onScopeDispose(() => subscriptions.forEach((unsubscribe) => unsubscribe()))
</script>

<template>
  <div
    v-if="context"
    ref="operationRoot"
    class="scalar-app references-container operation-container"
    :class="{
      'light-mode': darkMode === false,
      'dark-mode': darkMode === true,
    }">
    <ScalarTeleportRoot>
      <OperationRenderer
        :id="operationId"
        :key="
          JSON.stringify([
            context.document['x-scalar-navigation']?.name,
            path,
            method,
          ])
        "
        :anchorCopyStatus
        :authStore="store.auth"
        :clientOptions
        :document="context.document"
        embedded
        :eventBus
        :expansion
        :isWebhook="false"
        :method
        :options
        :path
        :pathValue="getResolvedPathItem(context.pathValue)"
        :scrollTargetId
        :securitySchemes
        :selectedClient="store.workspace['x-scalar-default-client']"
        :selectedExample="store.workspace['x-scalar-default-example']"
        :server
        :serverPathValue="context.pathValue" />
    </ScalarTeleportRoot>
  </div>
</template>

<style scoped>
.operation-container {
  container: references-container / inline-size;
  --refs-viewport-height: 100dvh;
  --refs-viewport-offset: 0px;

  background-color: var(--scalar-background-1);
  color: var(--scalar-color-1);
  font-family: var(--scalar-font);
}
</style>

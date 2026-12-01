export { activationDictionary, type ActivationDictionary } from "./dictionary"
export { activationStore, type ActivationState, type ActivationStore } from "./store"
export { ActivationGate, type ActivationGateInject, type ActivationGateProps } from "./gate"
export {
  ACTIVATION_HEADER,
  ACTIVATION_PLUGIN_ID,
  activationConfigSchema,
  activationPlugin,
  DEFAULT_VERIFY_ENDPOINT,
  resolveActivationRequired,
  resolveVerifyEndpoint,
  verifyActivationToken,
  type ActivationPluginConfig,
  type ActivationVerifyOutcome,
} from "./plugin"

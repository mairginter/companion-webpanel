# Module actions (experimental, Companion 5.1.4)

Add element > Module item > Actions, choose a module item and its parameters, then add and save the panel. In view mode, pressing the native button requests dispatch through Companion. No Companion grid button is created.

The backend uses Companion's internal admin tRPC protocol to create a disabled, event-free trigger on demand and reuses it for the same connection, definition and configured options. It verifies the trigger before dispatch and never retries an ambiguous execution. A response acknowledges dispatch, not equipment confirmation. Managed triggers are visible in Companion and should not be edited. They are not yet automatically removed when widgets are deleted. Unsupported option types are blocked. The internal protocol is version-dependent; live hardware testing and feedback subscriptions remain pending. Keep both applications on a trusted private network.

The action button works only from a saved panel. Existing button-based widgets continue to work unchanged. Companion triggers are shared by equivalent bindings; duplicated widgets therefore reuse the same native trigger.

To change a binding, select the widget in edit mode and choose **Change action or parameters**. The existing widget label and appearance are preserved. After deleting or changing bindings, unused WebPanel-managed triggers can be removed manually in Companion's Triggers tab; removing a still-used trigger is safe because it will be recreated on the next press. Do not edit managed triggers. The button's accepted state is not feedback.

/**
 * The handles whose `form.Field` renders over the server's HTML. Only a hook can
 * tell, and `textProps` isn't one. It removes a handle once its control mounts.
 */
export const hydrating = new WeakSet();

import { hydrateRoots } from "@lunarhue/forms-e2e/contract";
import { hydrate } from "@solidjs/web";
import { App } from "@lunarhue/forms-e2e-solid-shared/app";

hydrateRoots((container) => hydrate(() => <App path={location.pathname} />, container));

import { App } from "@lunarhue/forms-e2e-react-shared/app";
import { hydrateRoots } from "@lunarhue/forms-e2e/contract";
import { hydrateRoot } from "react-dom/client";

hydrateRoots((container) => void hydrateRoot(container, <App path={location.pathname} />));

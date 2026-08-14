import { projectPackCatalogForLegacyClient } from "../../src/projections/legacy-pack";
import { scenarioPackDefaultVersions, scenarioPacks } from "../../src/scenario/registry";
import { SimulationApp as ClientSimulationApp } from "./simulation/SimulationApp";

export function SimulationApp({ initialDisplayName }: { initialDisplayName: string }) {
  return (
    <ClientSimulationApp
      initialDisplayName={initialDisplayName}
      scenarioPacks={projectPackCatalogForLegacyClient(scenarioPacks, scenarioPackDefaultVersions)}
    />
  );
}

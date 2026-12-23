import { WingModel } from '../../src/models/types.ts'
import { buildPlan, type Plan } from './plan.ts'
import { recordInventory } from './record.ts'
import type { ModelName } from './results.ts'

const WING_MODELS: Record<ModelName, WingModel> = {
	Compact: WingModel.Compact,
	Full: WingModel.Full,
	Rack: WingModel.Rack,
}

export async function plansPerModel(): Promise<Record<ModelName, Plan>> {
	const out = {} as Record<ModelName, Plan>
	for (const [name, model] of Object.entries(WING_MODELS) as [ModelName, WingModel][]) {
		out[name] = buildPlan(await recordInventory(model))
	}
	return out
}

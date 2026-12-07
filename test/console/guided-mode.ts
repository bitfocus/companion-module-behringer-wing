/** A guided run in a terminal draws the guided screen, which then owns the terminal, keys included. */
export function drawsGuidedScreen(): boolean {
	return process.env.WING_GUIDED === '1' && process.stdin.isTTY && process.stdout.isTTY
}

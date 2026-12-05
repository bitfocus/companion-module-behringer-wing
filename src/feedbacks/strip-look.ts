import type { CompanionAdvancedFeedbackResult } from '@companion-module/base'
import { combineRgb } from '@companion-module/base'

type Rgb = readonly [number, number, number]

// Approximations of the console's palette, indexed by the value of `col`
const CONSOLE_COLORS: Readonly<Record<number, Rgb>> = {
	1: [110, 134, 160], // Gray Blue
	2: [40, 100, 220], // Medium Blue
	3: [20, 40, 160], // Dark Blue
	4: [0, 190, 200], // Turquoise
	5: [0, 180, 40], // Green
	6: [120, 140, 20], // Olive Green
	7: [240, 220, 0], // Yellow
	8: [150, 85, 30], // Brown
	9: [220, 20, 20], // Red
	10: [255, 110, 90], // Coral
	11: [220, 0, 180], // Magenta
	12: [130, 40, 200], // Purple
	13: [255, 140, 0], // Orange
	14: [120, 190, 255], // Light Blue
	15: [250, 150, 130], // Salmon
	16: [0, 128, 128], // Teal
	17: [70, 70, 70], // Dark Gray
	18: [190, 190, 190], // Light Gray
}

/** WCAG relative luminance of an sRGB colour, 0 (black) to 1 (white). */
function luminance([r, g, b]: Rgb): number {
	const linear = (c: number): number => {
		const s = c / 255
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
	}
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/**
 * Map a console colour index to a background colour and a readable text colour.
 * @returns undefined for an index the console palette does not have
 */
export function consoleColorStyle(index: number): { bgcolor: number; color: number } | undefined {
	const rgb = CONSOLE_COLORS[index]
	if (!rgb) return undefined
	// Black or white, whichever contrasts more: the two ratios are equal at a luminance of about 0.179
	const darkText = luminance(rgb) > 0.179
	return { bgcolor: combineRgb(...rgb), color: darkText ? combineRgb(0, 0, 0) : combineRgb(255, 255, 255) }
}

/**
 * Build the button style for a strip's colour index and name.
 * @param show which parts of the look to apply
 * @param textColor whether the colour also sets a contrasting text colour
 * @returns only the style properties that are known and selected
 */
export function stripLookStyle(
	colorIndex: number | undefined,
	name: string | undefined,
	show: string,
	textColor: boolean,
): CompanionAdvancedFeedbackResult {
	const style: CompanionAdvancedFeedbackResult = {}
	const colorStyle = show !== 'name' && colorIndex !== undefined ? consoleColorStyle(colorIndex) : undefined
	if (colorStyle) {
		style.bgcolor = colorStyle.bgcolor
		if (textColor) style.color = colorStyle.color
	}
	if (show !== 'color' && name) style.text = name
	return style
}

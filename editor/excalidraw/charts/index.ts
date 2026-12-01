import type { RenderEnvironment } from "@excalidraw/element";
import type { ChartType } from "@excalidraw/element/types";

import { renderBarChart } from "./charts.bar";
import { renderLineChart } from "./charts.line";
import { tryParseCells, tryParseNumber, tryParseSpreadsheet } from "./charts.parse";
import { renderRadarChart } from "./charts.radar";

import type { ChartElements, Spreadsheet } from "./charts.types";

export { isSpreadsheetValidForChartType } from "./charts.helpers";
export {
  type ChartElements,
  type ParseSpreadsheetResult,
  type Spreadsheet,
  type SpreadsheetSeries,
} from "./charts.types";
export { tryParseCells, tryParseNumber, tryParseSpreadsheet };

export const renderSpreadsheet = (
  chartType: ChartType,
  spreadsheet: Spreadsheet,
  x: number,
  y: number,
  colorSeed?: number,
  renderEnvironment?: RenderEnvironment,
): ChartElements | null => {
  if (chartType === "line") {
    return renderLineChart(spreadsheet, x, y, colorSeed, renderEnvironment);
  }
  if (chartType === "radar") {
    return renderRadarChart(spreadsheet, x, y, colorSeed, renderEnvironment);
  }
  return renderBarChart(spreadsheet, x, y, colorSeed, renderEnvironment);
};

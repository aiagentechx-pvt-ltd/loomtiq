import { ChartLegend, type ChartLegendItem, type SwatchTone } from './chart-legend';
import { toneFill } from './tone-fill';
import { useMessages } from '../provider/use-ui';

const DEFAULT_COLUMNS = 5;

export interface TileMapTile {
  key: string;
  /** Names the tile, such as a position number. */
  label: string;
  /** One short word or figure under the label, such as a percentage. */
  caption: string;
  /** `neutral` is a grey for tiles that carry no state. */
  tone: SwatchTone;
  /** A strong fill with light text instead of the soft one, for the tiles that matter most. */
  solid?: boolean;
  /** A 3px outline around the tile, and the word "marked" in its accessible name. */
  marked?: boolean;
}

export interface TileMapProps {
  /** Already translated by the caller; it names the grid. */
  'aria-label': string;
  tiles: readonly TileMapTile[];
  /** Tiles in each row. */
  columns?: number;
  /** One swatch and word for each tone the tiles use. It shows even when there are no tiles. */
  legend: readonly ChartLegendItem[];
}

/** A grid of small labelled tiles, each filled in a tone, with a legend below. */
export function TileMap({
  'aria-label': ariaLabel,
  tiles,
  columns = DEFAULT_COLUMNS,
  legend,
}: TileMapProps) {
  const t = useMessages();
  return (
    <div className="lq-tile-map">
      {tiles.length > 0 ? (
        <ul
          className="lq-tile-map-grid"
          role="list"
          aria-label={ariaLabel}
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {tiles.map((tile) => (
            <li
              key={tile.key}
              className="lq-tile-map-tile"
              data-marked={tile.marked ? '' : undefined}
              style={toneFill(tile.tone, tile.solid ? 'strong' : 'soft')}
            >
              <span>{tile.label}</span>
              <span>{tile.caption}</span>
              {tile.marked ? <span className="lq-sr-only">{t('form.tileMap.marked')}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <ChartLegend items={legend} />
    </div>
  );
}

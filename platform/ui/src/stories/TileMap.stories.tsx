import type { Meta, StoryObj } from '@storybook/react-vite';
import { TileMap, type TileMapTile } from '../components/tile-map';

const legend = [
  { label: 'Empty', swatch: { tone: 'neutral' as const, fill: 'soft' as const } },
  { label: 'Partly used', swatch: { tone: 'blue' as const, fill: 'soft' as const } },
  { label: 'Full', swatch: { tone: 'neutral' as const, fill: 'strong' as const } },
  { label: 'Chosen', swatch: { tone: 'teal' as const, fill: 'strong' as const } },
  { label: 'Locked for count', swatch: { tone: 'amber' as const, fill: 'soft' as const } },
];

const tiles: readonly TileMapTile[] = [
  { key: '01', label: '01', caption: 'empty', tone: 'neutral' },
  { key: '02', label: '02', caption: '40%', tone: 'blue' },
  { key: '03', label: '03', caption: 'chosen', tone: 'teal', solid: true, marked: true },
  { key: '04', label: '04', caption: 'chosen', tone: 'teal', solid: true, marked: true },
  { key: '05', label: '05', caption: 'full', tone: 'neutral', solid: true },
  { key: '06', label: '06', caption: 'full', tone: 'neutral', solid: true },
  { key: '07', label: '07', caption: '65%', tone: 'blue' },
  { key: '08', label: '08', caption: 'empty', tone: 'neutral' },
  { key: '09', label: '09', caption: 'count', tone: 'amber' },
  { key: '10', label: '10', caption: '20%', tone: 'blue' },
];

const meta = {
  title: 'TileMap',
  component: TileMap,
  args: { 'aria-label': 'Row F', legend, tiles },
} satisfies Meta<typeof TileMap>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ThreeColumns: Story = { args: { columns: 3 } };

export const MarkedTiles: Story = { args: { tiles: tiles.filter((tile) => tile.marked) } };

export const SolidTiles: Story = { args: { tiles: tiles.filter((tile) => tile.solid) } };

export const NoTiles: Story = { args: { tiles: [] } };

export const Dark: Story = { parameters: { uiKit: { colorScheme: 'dark' } } };

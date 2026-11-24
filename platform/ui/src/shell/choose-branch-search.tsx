import { Button, Input } from 'antd';
import { useId } from 'react';
import { useMessages } from '../provider/use-ui';
import { IconSearch } from './glyphs';
import './shell.css';

interface BranchSearchProps {
  query: string;
  disabled: boolean;
  onChange: (query: string) => void;
}

/** The field that narrows a long branch list by name or code. */
export function BranchSearch({ query, disabled, onChange }: BranchSearchProps) {
  const t = useMessages();
  const id = useId();
  return (
    <div className="lq-choose-branch-search">
      <label htmlFor={id}>{t('shell.chooseBranch.search')}</label>
      <Input
        id={id}
        variant="filled"
        size="large"
        prefix={<IconSearch />}
        value={query}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        suffix={
          query ? (
            <Button type="text" size="small" onClick={() => onChange('')}>
              {t('shell.chooseBranch.search.clear')}
            </Button>
          ) : null
        }
      />
    </div>
  );
}

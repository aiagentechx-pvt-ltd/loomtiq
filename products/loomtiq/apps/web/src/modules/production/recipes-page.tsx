import { useState } from 'react';
import { useNavigate } from 'react-router';
import { httpProductionApi, RecipeListScreen } from '@loomtiq/production/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { writingFor } from './production-lookups';

/** Route chunk. The recipe list loads with this page, not with the shell entry. */
export default function RecipesPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpProductionApi());

  if (!menu) {
    return <AccessDenied code="AUTH-005" />;
  }
  const writing = writingFor(menu);
  return (
    <RecipeListScreen
      api={api}
      grants={menu.menus}
      findItems={writing?.findItems}
      onOpen={(recipeId) => void navigate(`/production/recipes/${encodeURIComponent(recipeId)}`)}
      onNew={writing ? () => void navigate('/production/recipes/new') : undefined}
    />
  );
}

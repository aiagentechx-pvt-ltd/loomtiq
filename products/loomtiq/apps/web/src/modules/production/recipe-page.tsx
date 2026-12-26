import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { httpProductionApi, NewRecipeScreen, RecipeScreen } from '@loomtiq/production/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { writingFor } from './production-lookups';

const LIST_HREF = '/production/recipes';
const NEW_RECIPE = 'new';

/** Route chunk. `new` is the form; any other text is a recipe id and shows that recipe. */
export default function RecipePage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const { '*': recipeId = '' } = useParams();
  const [api] = useState(() => httpProductionApi());

  if (!menu) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (recipeId === '') {
    return <Navigate to={LIST_HREF} replace />;
  }
  const writing = writingFor(menu);
  const goTo = (href: string) => void navigate(href);
  if (recipeId !== NEW_RECIPE) {
    return (
      <RecipeScreen
        api={api}
        grants={menu.menus}
        personId={menu.user.id}
        writing={writing}
        recipeId={recipeId}
        listHref={LIST_HREF}
        onCrumb={goTo}
      />
    );
  }
  if (!writing) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <NewRecipeScreen
      {...writing}
      api={api}
      grants={menu.menus}
      listHref={LIST_HREF}
      onNavigate={goTo}
      onSaved={(savedId) => {
        goTo(`${LIST_HREF}/${encodeURIComponent(savedId)}`);
      }}
    />
  );
}

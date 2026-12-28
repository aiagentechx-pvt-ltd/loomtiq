import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { httpProductionApi, NewOrderScreen, OrderScreen } from '@loomtiq/production/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { writingFor } from './production-lookups';

const LIST_HREF = '/production/orders';
const NEW_ORDER = 'new';

/** Route chunk. `new` is the form; any other text is an order id and shows that order. */
export default function OrderPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const { '*': orderId = '' } = useParams();
  const [api] = useState(() => httpProductionApi());

  if (!menu) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (orderId === '') {
    return <Navigate to={LIST_HREF} replace />;
  }
  const writing = writingFor(menu);
  const goTo = (href: string) => void navigate(href);
  if (orderId !== NEW_ORDER) {
    return (
      <OrderScreen
        api={api}
        grants={menu.menus}
        writing={writing}
        orderId={orderId}
        listHref={LIST_HREF}
        onCrumb={goTo}
      />
    );
  }
  if (!writing) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <NewOrderScreen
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

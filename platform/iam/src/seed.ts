import { and, eq } from 'drizzle-orm';
import type { IamEnv } from './env.js';
import { addOrganizationHost } from './host.js';
import { loginKeyOf, provisionLogin, type Iam } from './login.js';
import { login, organization } from './schema.js';

  }

  const existing = await iam.db
    .select({ id: organization.id })
    .from(organization)
    .limit(1);
  let organizationId = existing[0]?.id;
  if (!organizationId) {
    const created = await ctx.adapter.create<{ id: string }>({
      model: 'organization',
    });
    organizationId = created.id;
  }
    await addOrganizationHost(iam.db, organizationId, host);
  }

  }
}

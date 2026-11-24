import 'reflect-metadata';

export const IS_PUBLIC = 'loomtiq:auth:public';
export const IS_AUTHENTICATED = 'loomtiq:auth:authenticated';
export const REQUIRED_PERMISSION = 'loomtiq:auth:permission';

/** No credential. Health and the sign-in handshake use this. */
export function Public(): ClassDecorator & MethodDecorator {
  return setFlag(IS_PUBLIC) as ClassDecorator & MethodDecorator;
}

/** A verified session or bearer token, with no extra permission. */
export function Authenticated(): ClassDecorator & MethodDecorator {
  return setFlag(IS_AUTHENTICATED) as ClassDecorator & MethodDecorator;
}

/** Catalogue key `module.menu.action`. The guard rejects an unknown key. */
export function RequirePermission(permission: string): ClassDecorator & MethodDecorator {
  return ((target: object, _propertyKey?: string | symbol, descriptor?: PropertyDescriptor) => {
    if (descriptor && 'value' in descriptor && descriptor.value) {
      Reflect.defineMetadata(REQUIRED_PERMISSION, permission, descriptor.value as object);
      return descriptor;
    }
    Reflect.defineMetadata(REQUIRED_PERMISSION, permission, target);
    return target;
  }) as ClassDecorator & MethodDecorator;
}

function setFlag(key: string) {
  return (target: object, _propertyKey?: string | symbol, descriptor?: PropertyDescriptor) => {
    if (descriptor && 'value' in descriptor && descriptor.value) {
      Reflect.defineMetadata(key, true, descriptor.value as object);
      return descriptor;
    }
    Reflect.defineMetadata(key, true, target);
    return target;
  };
}

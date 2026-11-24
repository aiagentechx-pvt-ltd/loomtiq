  let current: unknown = error;
      return true;
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

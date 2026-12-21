import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import { AuthError, AuthErrorCode, Authenticated, Public } from '@loomtiq/auth';
import type { UntrustedRequestScope } from '@loomtiq/tenancy';
import {
  AccessService,
  OIDC_COOKIE,
  SESSION_COOKIE,
  readCookie,
  type AccessHttpRequest,
} from '../application/session';
import {
  type PasswordRules,
  type SessionView,
  type AuthorisedBranch,
  type BranchAccess,
  type EndOtherSessionsResult,
  type Profile,
  type UserPreferences,
  type WorkingContext,
} from '@loomtiq/contracts';
import type { AccessPrincipal, MenuResponse } from '../application/principal';
import { PartyAllowed } from './party-allowed';
import { WriteErrorFilter } from './write-error.filter';

interface HttpReply {
  setHeader(name: string, value: string | readonly string[]): void;
  redirect(status: number, url: string): void;
}

@UseFilters(new WriteErrorFilter())
@Controller('auth')
export class AccessController {
  constructor(private readonly sessions: AccessService) {}

  @Get('login')
  @Public()
  async login(@Res() response: HttpReply): Promise<void> {
    try {
      const started = await this.sessions.beginSignIn();
      response.setHeader('Set-Cookie', started.cookie);
      response.redirect(302, started.url);
    } catch (error) {
      this.redirectError(response, error);
    }
  }

  @Get('callback')
  @Public()
  async callback(
    @Req() request: AccessHttpRequest,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() response: HttpReply,
  ): Promise<void> {
    try {
      const completed = await this.sessions.completeSignIn({
        oidcCookie: readCookie(header(request.headers.cookie), OIDC_COOKIE),
        code,
        state,
        error,
      });
      response.setHeader('Set-Cookie', completed.cookies);
      response.redirect(302, completed.redirectTo);
    } catch (caught) {
      this.redirectError(response, caught);
    }
  }

  @Post('logout')
  @Public()
  async logout(@Req() request: AccessHttpRequest, @Res() response: HttpReply): Promise<void> {
    try {
      const ended = await this.sessions.signOut(
        readCookie(header(request.headers.cookie), SESSION_COOKIE),
      );
      response.setHeader('Set-Cookie', ended.cookies);
      response.redirect(302, ended.url);
    } catch (error) {
      this.redirectError(response, error);
    }
  }

  @Post('refresh')
  @Authenticated()
  @PartyAllowed()
  refresh(@Req() request: AccessHttpRequest): { accessExpiresAt: string | null } {
    const principal = request.accessPrincipal;
    if (!principal) {
      throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
    }
    return { accessExpiresAt: principal.accessExpiresAt?.toISOString() ?? null };
  }

  @Get('menu')
  @Authenticated()
  @PartyAllowed()
  menu(@Req() request: AccessHttpRequest): MenuResponse {
    const principal = request.accessPrincipal;
    if (!principal) {
      throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
    }
    return this.sessions.menu(principal);
  }

  @Get('context')
  @Authenticated()
  @PartyAllowed()
  async context(@Req() request: AccessHttpRequest): Promise<{ data: WorkingContext }> {
    const principal = request.accessPrincipal;
    if (!principal) {
      throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
    }
    return { data: await this.sessions.context(principal) };
  }

  /** The branches the signed-in user may work in, for the branch chooser. */
  @Get('branches')
  @Authenticated()
  @PartyAllowed()
  async branches(@Req() request: AccessHttpRequest): Promise<{ data: AuthorisedBranch[] }> {
    return { data: await this.sessions.branches(signedIn(request)) };
  }

  /** Which no-branch screen the signed-in user sees. */
  @Get('branch-access')
  @Authenticated()
  @PartyAllowed()
  async branchAccess(@Req() request: AccessHttpRequest): Promise<{ data: BranchAccess }> {
    return { data: await this.sessions.branchAccess(signedIn(request)) };
  }

  /** The user's own request for branch access. Answers with the new state. */
  @Post('branch-access/requests')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async requestBranchAccess(
    @Req() request: AccessHttpRequest,
    @Body() body: unknown,
  ): Promise<{ data: BranchAccess }> {
    return { data: await this.sessions.requestBranchAccess(signedIn(request), body) };
  }

  /** The signed-in user's own profile. */
  @Get('profile')
  @Authenticated()
  @PartyAllowed()
  async profile(@Req() request: AccessHttpRequest): Promise<{ data: Profile }> {
    return { data: await this.sessions.profile(signedIn(request)) };
  }

  /** Sets or clears the signed-in user's own default branch. */
  @Patch('default-branch')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authenticated()
  @PartyAllowed()
  setDefaultBranch(@Req() request: AccessHttpRequest, @Body() body: unknown): Promise<void> {
    return this.sessions.setDefaultBranch(signedIn(request), body);
  }

  /** The signed-in user's own preferences. */
  @Get('preferences')
  @Authenticated()
  @PartyAllowed()
  async preferences(
    @Req() request: AccessHttpRequest,
  ): Promise<{ ['data']: UserPreferences }> {
    return { ['data']: await this.sessions.preferences(signedIn(request)) };
  }

  /** Partial update of the signed-in user's own preferences. */
  @Patch('preferences')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  @PartyAllowed()
  async updatePreferences(
    @Req() request: AccessHttpRequest,
    @Body() body: unknown,
  ): Promise<{ ['data']: UserPreferences }> {
    return { ['data']: await this.sessions.updatePreferences(signedIn(request), body) };
  }

  /** Ends the user's other sessions; the one that asks stays signed in. */
  @Post('sessions/end-others')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  @PartyAllowed()
  async endOtherSessions(
    @Req() request: AccessHttpRequest,
  ): Promise<{ data: EndOtherSessionsResult }> {
    return { data: await this.sessions.endOtherSessions(signedIn(request)) };
  }

  /** The password rules in force for the user's customer. */
  @Get('password-rules')
  @Authenticated()
  @PartyAllowed()
  passwordRules(@Req() request: AccessHttpRequest): Promise<{ data: PasswordRules }> {
    return this.sessions.passwordRules(signedIn(request));
  }

  /** Changes the signed-in user's password and ends their other sessions. */
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authenticated()
  @PartyAllowed()
  changePassword(@Req() request: AccessHttpRequest, @Body() body: unknown): Promise<void> {
    return this.sessions.changePassword(
      signedIn(request),
      body,
      clientOf(request, signedIn(request).tenantId),
    );
  }

  /**
   * The state of the session behind the cookie. It answers while the session is
   * locked or has ended, so the screen can show the lock or the timeout. It is not activity.
   */
  @Get('session')
  @Public()
  async session(@Req() request: AccessHttpRequest): Promise<{ data: SessionView }> {
    return { data: await this.sessions.sessionView(cookieOf(request)) };
  }

  /** A heartbeat from the person's activity. A locked session never reaches it: `AUTH-011`. */
  @Post('session/activity')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authenticated()
  @PartyAllowed()
  activity(@Req() request: AccessHttpRequest): Promise<void> {
    return this.sessions.activity(signedIn(request));
  }

  /** Opens a locked session with the password, which IAM checks. */
  @Post('session/unlock')
  @HttpCode(HttpStatus.OK)
  @Public()
  unlock(@Req() request: AccessHttpRequest, @Body() body: unknown): Promise<MenuResponse> {
    return this.sessions.unlock(cookieOf(request), body, clientOf(request, 'no-session'));
  }

  /**
   * @deprecated The branch now travels with each request as `X-Loomtiq-Branch`.
   * This route keeps working until the web shell sends the header; then it is removed.
   */
  @Post('active-branch')
  @Authenticated()
  @PartyAllowed()
  switchBranch(@Req() request: AccessHttpRequest, @Body() body: unknown): Promise<MenuResponse> {
    const principal = request.accessPrincipal;
    if (!principal) {
      throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
    }
    const branchId = isRecord(body) && typeof body.branchId === 'string' ? body.branchId : '';
    return this.sessions.switchBranch(
      principal,
      branchId,
      isRecord(body) ? (body as UntrustedRequestScope) : undefined,
    );
  }

  private redirectError(response: HttpReply, error: unknown): void {
    const code = error instanceof AuthError ? error.code : AuthErrorCode.providerFailed;
    response.redirect(302, `${this.sessions.webOrigin}/?error=${code}`);
  }
}

function cookieOf(request: AccessHttpRequest): string | undefined {
  return readCookie(header(request.headers.cookie), SESSION_COOKIE);
}

/**
 * Where the request came from. `request.ip` is the socket's address, or the one a trusted proxy
 * reported (`trust proxy`): never a header the client chose. With no address the caller shares one
 * bucket, named by `fallbackKey`, rather than none.
 */
function clientOf(
  request: AccessHttpRequest,
  fallbackKey: string,
): { ip: string; userAgent: string | null } {
  return {
    ip: (request.ip?.replace(/^::ffff:/i, '') ?? `unknown:${fallbackKey}`).slice(0, 64),
    userAgent: header(request.headers['user-agent'])?.slice(0, 400) ?? null,
  };
}

function signedIn(request: AccessHttpRequest): AccessPrincipal {
  if (!request.accessPrincipal) {
    throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
  }
  return request.accessPrincipal;
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

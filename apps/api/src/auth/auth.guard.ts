import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, type TokenPayload } from './auth.service';

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.headers.authorization;
    const queryToken =
      typeof req.query?.token === 'string' ? req.query.token : undefined;

    let token: string | undefined;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
    } else if (queryToken?.trim()) {
      token = queryToken.trim();
    }

    if (!token) {
      throw new UnauthorizedException('Vui lòng đăng nhập để sử dụng BuSub.');
    }

    req.user = this.authService.verifyAccessToken(token);
    return true;
  }
}

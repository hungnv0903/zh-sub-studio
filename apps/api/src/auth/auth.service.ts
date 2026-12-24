import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { Model } from 'mongoose';
import { User, type UserDocument } from './schemas/user.schema';

export interface TokenPayload {
  sub: string;
  email: string;
  exp: number;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export function signToken(payload: TokenPayload, secret: string): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token: string, secret: string): TokenPayload {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new UnauthorizedException('Invalid auth token format.');
  }

  const data = `${parts[0]}.${parts[1]}`;
  const expectedSig = createHmac('sha256', secret).update(data).digest('base64url');
  const a = Buffer.from(expectedSig, 'utf8');
  const b = Buffer.from(parts[2], 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new UnauthorizedException('Invalid auth token signature.');
  }

  const payload = JSON.parse(base64UrlDecode(parts[1])) as TokenPayload;
  if (Date.now() > payload.exp) {
    throw new UnauthorizedException('Auth token expired.');
  }
  return payload;
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly fallbackSecret = randomBytes(32).toString('hex');

  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly configService: ConfigService,
  ) {}

  getSecret(): string {
    return (
      this.configService.get<string>('AUTH_SECRET')?.trim() ||
      this.fallbackSecret
    );
  }

  verifyAccessToken(token: string): TokenPayload {
    return verifyToken(token, this.getSecret());
  }

  private todayKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  async register(email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const existing = await this.userModel.findOne({ email: normalized }).exec();
    if (existing) {
      throw new ConflictException('Email is already registered.');
    }

    const user = await this.userModel.create({
      email: normalized,
      passwordHash: hashPassword(password),
      dailyLineLimit: Number(
        this.configService.get<string>('DAILY_FREE_LINE_LIMIT', '5000'),
      ),
      dailyLinesUsed: 0,
      quotaDate: this.todayKey(),
    });

    const token = signToken(
      {
        sub: String(user._id),
        email: user.email,
        exp: Date.now() + TOKEN_TTL_MS,
      },
      this.getSecret(),
    );

    return {
      token,
      user: {
        id: String(user._id),
        email: user.email,
        dailyLineLimit: user.dailyLineLimit,
        dailyLinesUsed: user.dailyLinesUsed,
      },
    };
  }

  async login(email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.userModel.findOne({ email: normalized }).exec();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const today = this.todayKey();
    if (user.quotaDate !== today) {
      user.quotaDate = today;
      user.dailyLinesUsed = 0;
      await user.save();
    }

    const token = signToken(
      {
        sub: String(user._id),
        email: user.email,
        exp: Date.now() + TOKEN_TTL_MS,
      },
      this.getSecret(),
    );

    return {
      token,
      user: {
        id: String(user._id),
        email: user.email,
        dailyLineLimit: user.dailyLineLimit,
        dailyLinesUsed: user.dailyLinesUsed,
      },
    };
  }

  async getProfileFromHeader(authHeader?: string) {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer token.');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = this.verifyAccessToken(token);
    const user = await this.userModel.findById(payload.sub).exec();
    if (!user) {
      throw new UnauthorizedException('Account not found.');
    }

    const today = this.todayKey();
    if (user.quotaDate !== today) {
      user.quotaDate = today;
      user.dailyLinesUsed = 0;
      await user.save();
    }

    return {
      id: String(user._id),
      email: user.email,
      dailyLineLimit: user.dailyLineLimit,
      dailyLinesUsed: user.dailyLinesUsed,
      remainingLines: Math.max(0, user.dailyLineLimit - user.dailyLinesUsed),
    };
  }
}

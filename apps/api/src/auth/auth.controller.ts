import { Body, Controller, Get, Headers, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';
import { AuthService } from './auth.service';

class AuthCredentialsDto {
  @ApiProperty({ example: 'creator@busub.vn' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'MatKhau123!', minLength: 6 })
  @IsString()
  @MinLength(6)
  password!: string;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Đăng ký tài khoản mới và nhận Bearer token' })
  register(@Body() dto: AuthCredentialsDto) {
    return this.authService.register(dto.email, dto.password);
  }

  @Post('login')
  @ApiOperation({ summary: 'Đăng nhập và nhận Bearer token' })
  login(@Body() dto: AuthCredentialsDto) {
    return this.authService.login(dto.email, dto.password);
  }

  @Get('me')
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Lấy thông tin tài khoản và hạn mức dịch trong ngày' })
  me(@Headers('authorization') authHeader?: string) {
    return this.authService.getProfileFromHeader(authHeader);
  }
}

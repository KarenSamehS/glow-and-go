import { applyDecorators, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Roles, RolesGuard } from './roles.guard';

/** Protects an endpoint, or every endpoint of a controller. */
export const AdminOnly = () =>
  applyDecorators(
    Roles('admin'),
    UseGuards(AuthGuard('jwt'), RolesGuard),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({
      description: 'The access token is missing, wrong or too old.',
    }),
  );

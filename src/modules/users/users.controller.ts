import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { SwaggerAuth } from "@common/decorators/swagger-auth.decorator";
import { WebRoute } from "@common/decorators/response-type.decorator";
import { Roles } from "@common/decorators/roles.decorator";
import { CurrentUser } from "@common/decorators/current-user.decorator";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ROLE } from "@common/constants";
import { UsersService } from "./users.service";
import { CreateUserDto, GetUsersQueryDto, UpdateUserDto } from "./dto/users.dto";

@ApiTags("Users")
@WebRoute()
@SwaggerAuth()
@Controller("users")
export class UsersController {
  constructor(private readonly service: UsersService) {}

  @Post()
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "Create an admin-panel user" })
  async create(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.create(dto, user);
    return res.status(result.status).json(result);
  }

  @Get()
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "List users (paginated, org-scoped)" })
  async findAll(
    @Query() query: GetUsersQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findAll(query, user);
    return res.status(result.status).json(result);
  }

  @Get(":id")
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "Get a user" })
  async findOne(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findOne(id, user);
    return res.status(result.status).json(result);
  }

  @Patch(":id")
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "Update a user (role/status/password changes end their session)" })
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.update(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Delete(":id")
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "Deactivate a user (soft delete)" })
  async remove(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.deactivate(id, user);
    return res.status(result.status).json(result);
  }
}

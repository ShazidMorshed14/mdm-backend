import { Request } from "express";

export interface RequestWithAttachments extends Request {
  attachments?: any;
}

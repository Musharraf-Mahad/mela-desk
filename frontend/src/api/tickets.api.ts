import apiClient from './client';
import type { ApiResponse } from '../types/api';
import type {
  Ticket,
  Comment,
  CreateTicketPayload,
  PaginatedTickets,
  TicketFilterParams,
  TicketStatus,
  TicketRating,
  TicketRatingState,
} from '../types/ticket';

export const ticketApi = {
  async createTicket(payload: CreateTicketPayload): Promise<Ticket> {
    if (payload.files && payload.files.length > 0) {
      const formData = new FormData();
      formData.append('subject', payload.subject);
      formData.append('description', payload.description);
      formData.append('category', payload.category);
      formData.append('priority', payload.priority);
      if (payload.departmentId) {
        formData.append('departmentId', payload.departmentId);
      }
      for (const file of payload.files) {
        formData.append('files', file);
      }
      const res = await apiClient.post<ApiResponse<{ ticket: Ticket }>>('/tickets', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      if (!res.data.data?.ticket) {
        throw new Error(res.data.message || 'Failed to create ticket');
      }
      return res.data.data.ticket;
    }

    const { files: _files, ...body } = payload;
    const res = await apiClient.post<ApiResponse<{ ticket: Ticket }>>('/tickets', body);
    if (!res.data.data?.ticket) {
      throw new Error(res.data.message || 'Failed to create ticket');
    }
    return res.data.data.ticket;
  },

  async getTickets(params?: TicketFilterParams): Promise<PaginatedTickets> {
    const query: Record<string, string | number> = {};
    if (params?.status && params.status !== 'all') query.status = params.status;
    if (params?.priority && params.priority !== 'all') query.priority = params.priority;
    if (params?.category && params.category !== 'all') query.category = params.category;
    if (params?.departmentId && params.departmentId !== 'all') query.departmentId = params.departmentId;
    if (params?.search && params.search.trim()) query.search = params.search.trim();
    if (params?.page) query.page = params.page;
    if (params?.pageSize) query.pageSize = params.pageSize;

    const res = await apiClient.get<ApiResponse<PaginatedTickets>>('/tickets', { params: query });
    if (!res.data.data) {
      throw new Error(res.data.message || 'Failed to load tickets');
    }
    return res.data.data;
  },

  async getQueue(params?: TicketFilterParams): Promise<PaginatedTickets> {
    const query: Record<string, string | number> = {};
    if (params?.priority && params.priority !== 'all') query.priority = params.priority;
    if (params?.category && params.category !== 'all') query.category = params.category;
    if (params?.search && params.search.trim()) query.search = params.search.trim();
    if (params?.page) query.page = params.page;
    if (params?.pageSize) query.pageSize = params.pageSize;

    const res = await apiClient.get<ApiResponse<PaginatedTickets>>('/tickets/queue', { params: query });
    if (!res.data.data) {
      throw new Error(res.data.message || 'Failed to load support queue');
    }
    return res.data.data;
  },

  async getTicketById(ticketId: string): Promise<Ticket> {
    const res = await apiClient.get<ApiResponse<{ ticket: Ticket }>>(`/tickets/${ticketId}`);
    if (!res.data.data?.ticket) {
      throw new Error(res.data.message || 'Failed to load ticket details');
    }
    return res.data.data.ticket;
  },

  async addComment(ticketId: string, body: string, isInternal = false): Promise<Comment> {
    const payload: { body: string; isInternal?: boolean } = { body };
    if (isInternal) {
      payload.isInternal = true;
    }
    const res = await apiClient.post<ApiResponse<{ comment: Comment }>>(
      `/tickets/${ticketId}/comments`,
      payload
    );
    if (!res.data.data?.comment) {
      throw new Error(res.data.message || 'Failed to post comment');
    }
    return res.data.data.comment;
  },

  async updateStatus(ticketId: string, status: TicketStatus): Promise<Ticket> {
    const res = await apiClient.patch<ApiResponse<{ ticket: Ticket }>>(
      `/tickets/${ticketId}/status`,
      { status }
    );
    if (!res.data.data?.ticket) {
      throw new Error(res.data.message || 'Failed to update ticket status');
    }
    return res.data.data.ticket;
  },

  async assignTicket(ticketId: string, assigneeId: string | null): Promise<Ticket> {
    const res = await apiClient.patch<ApiResponse<{ ticket: Ticket }>>(
      `/tickets/${ticketId}/assignee`,
      { assigneeId }
    );
    if (!res.data.data?.ticket) {
      throw new Error(res.data.message || 'Failed to update ticket assignee');
    }
    return res.data.data.ticket;
  },

  async updateTicketDepartment(ticketId: string, departmentId: string | null): Promise<Ticket> {
    const res = await apiClient.patch<ApiResponse<{ ticket: Ticket }>>(
      `/tickets/${ticketId}/department`,
      { departmentId }
    );
    if (!res.data.data?.ticket) {
      throw new Error(res.data.message || 'Failed to update ticket department');
    }
    return res.data.data.ticket;
  },

  async claimTicket(ticketId: string): Promise<Ticket> {
    const res = await apiClient.post<ApiResponse<{ ticket: Ticket }>>(
      `/tickets/${ticketId}/claim`
    );
    if (!res.data.data?.ticket) {
      throw new Error(res.data.message || 'Failed to claim ticket');
    }
    return res.data.data.ticket;
  },

  async getTicketRating(ticketId: string): Promise<TicketRatingState> {
    const res = await apiClient.get<ApiResponse<TicketRatingState>>(
      `/tickets/${ticketId}/rating`
    );
    if (!res.data.data) {
      throw new Error(res.data.message || 'Failed to load ticket rating');
    }
    return res.data.data;
  },

  async submitTicketRating(
    ticketId: string,
    payload: { rating: number; comment?: string | null }
  ): Promise<TicketRating> {
    const res = await apiClient.post<ApiResponse<{ rating: TicketRating }>>(
      `/tickets/${ticketId}/rating`,
      payload
    );
    if (!res.data.data?.rating) {
      throw new Error(res.data.message || 'Failed to submit ticket rating');
    }
    return res.data.data.rating;
  },
};

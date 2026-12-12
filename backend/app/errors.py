class DomainError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def not_found(what: str) -> DomainError:
    return DomainError(404, "not_found", f"{what} not found")


def conflict(code: str, message: str) -> DomainError:
    return DomainError(409, code, message)


def invalid(code: str, message: str) -> DomainError:
    return DomainError(422, code, message)

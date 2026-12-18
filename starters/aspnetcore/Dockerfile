# Build from the repository root (the starter references packages/dotnet by project):
#   docker build -f starters/aspnetcore/Dockerfile -t loomwork-aspnetcore .
#   docker run -p 8080:8080 --env-file starters/aspnetcore/.env loomwork-aspnetcore
# For .NET 8 (LTS): --build-arg DOTNET_VERSION=8.0 --build-arg TARGET_FRAMEWORK=net8.0
# Listens on 8080, or on $PORT when the host sets it (Railway, Render and similar).
ARG DOTNET_VERSION=11.0

FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
ARG TARGET_FRAMEWORK=net11.0
WORKDIR /src
COPY packages/dotnet/README.md packages/dotnet/README.md
COPY packages/dotnet/src/Loomwork.Client/ packages/dotnet/src/Loomwork.Client/
COPY starters/aspnetcore/src/Loomwork.Starter/ starters/aspnetcore/src/Loomwork.Starter/
RUN dotnet publish starters/aspnetcore/src/Loomwork.Starter/Loomwork.Starter.csproj \
    -c Release -f ${TARGET_FRAMEWORK} -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:${DOTNET_VERSION}
# Bring the operating-system packages up to date: the base image is rebuilt less often than fixes are published
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_HTTP_PORTS=8080
# Behind the host's TLS proxy: trust X-Forwarded-Proto/For so HTTPS is detected (secure cookies, HSTS).
ENV ASPNETCORE_FORWARDEDHEADERS_ENABLED=true
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Loomwork.Starter.dll"]

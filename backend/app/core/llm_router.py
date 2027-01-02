"""
Control-plane LLM factory and structured-output invoker.
Routes requests per component (C1/C2/C3/C4) to local Ollama (PDPA/GDPR safe)
or Cloud LLMs (Gemini/OpenAI) with `temperature=0.0` for deterministic schema reasoning.
"""

from __future__ import annotations

from typing import Literal, TypeVar
import httpx
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI
from pydantic import BaseModel

from app.core.config import settings
from app.core.schemas import PrivacyMode

SchemaT = TypeVar("SchemaT", bound=BaseModel)
ComponentId = Literal["C1", "C2", "C3", "C4"]


def _resolve_ollama_target(component: ComponentId) -> tuple[str, str]:
    """Resolve component-specific Ollama endpoint & model, falling back to shared defaults."""
    key = component.lower()
    base_url = getattr(settings, f"{key}_ollama_base_url", "").strip() or settings.ollama_base_url
    model_name = getattr(settings, f"{key}_ollama_model_name", "").strip() or settings.ollama_model_name
    return base_url, model_name


def get_control_plane_llm(
    privacy_mode: PrivacyMode,
    component: ComponentId = "C2",
) -> BaseChatModel:
    """Instantiate the deterministic chat model matching the job's privacy policy and component."""
    if privacy_mode == "LOCAL_OLLAMA":
        base_url, model_name = _resolve_ollama_target(component)
        return ChatOllama(
            base_url=base_url,
            model=model_name,
            temperature=0.0,
            num_ctx=settings.ollama_num_ctx,
            format="json",
        )

    if settings.cloud_llm_provider == "gemini":
        if not settings.gemini_api_key:
            raise ValueError("GEMINI_API_KEY is missing in backend/.env for CLOUD_SYNTHETIC mode.")
        return ChatGoogleGenerativeAI(
            model=settings.gemini_model_name,
            api_key=settings.gemini_api_key,
            temperature=0.0,
        )

    if not settings.openai_api_key:
        raise ValueError("OPENAI_API_KEY is missing in backend/.env for CLOUD_SYNTHETIC mode.")
    return ChatOpenAI(
        model=settings.openai_model_name,
        api_key=settings.openai_api_key,
        temperature=0.0,
    )


async def invoke_structured_agent(
    *,
    privacy_mode: PrivacyMode,
    system_prompt: str,
    user_payload: str,
    response_schema: type[SchemaT],
    max_retries: int = 2,
    component: ComponentId = "C2",
) -> SchemaT:
    """
    Invoke the control-plane LLM bound to a strict Pydantic `response_schema`,
    feeding validation errors back to the model for bounded self-correction.
    """
    llm = get_control_plane_llm(privacy_mode, component=component)
    structured_llm = llm.with_structured_output(response_schema)

    messages = [
        SystemMessage(content=system_prompt),
        HumanMessage(content=user_payload),
    ]

    last_error: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            result = await structured_llm.ainvoke(messages)
            if isinstance(result, response_schema):
                return result
            return response_schema.model_validate(result)
        except (httpx.ConnectError, httpx.TimeoutException) as exc:
            base_url, model_name = _resolve_ollama_target(component)
            raise RuntimeError(
                f"Component {component} LLM endpoint unreachable ({model_name} @ {base_url}): {exc}"
            ) from exc
        except Exception as exc:
            last_error = exc
            if attempt < max_retries:
                messages.append(
                    HumanMessage(
                        content=(
                            f"Validation error on previous JSON output: {exc}. "
                            "Return ONLY valid JSON strictly matching the required schema."
                        )
                    )
                )

    raise RuntimeError(
        f"Component {component} LLM failed structured validation after {max_retries + 1} attempts: {last_error}"
    )

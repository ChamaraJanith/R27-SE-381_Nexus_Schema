"""
Control-plane LLM factory and structured-output invoker.
Routes requests to local Ollama (PDPA/GDPR safe) or Cloud LLMs (Gemini/OpenAI)
with `temperature=0.0` for deterministic schema reasoning.
"""

from __future__ import annotations

import os
from typing import TypeVar
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI
from pydantic import BaseModel

from app.core.config import settings
from app.core.schemas import PrivacyMode

SchemaT = TypeVar("SchemaT", bound=BaseModel)


def get_control_plane_llm(privacy_mode: PrivacyMode) -> BaseChatModel:
    """Instantiate the deterministic chat model matching the job's privacy policy."""
    if privacy_mode == "LOCAL_OLLAMA":
        return ChatOllama(
            base_url=settings.ollama_base_url,
            model=settings.ollama_model_name,
            temperature=0.0,
            num_ctx=int(os.getenv("OLLAMA_NUM_CTX", "4096")),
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
) -> SchemaT:
    """
    Invoke the control-plane LLM bound to a strict Pydantic `response_schema`,
    feeding validation errors back to the model for bounded self-correction.
    """
    llm = get_control_plane_llm(privacy_mode)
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
        f"Control plane LLM failed structured validation after {max_retries + 1} attempts: {last_error}"
    )